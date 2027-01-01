import { readFileSync } from 'node:fs'
import ExcelJS, { type Worksheet } from 'exceljs'
import JSZip from 'jszip'
import { SaxesParser, type SaxesTagPlain } from 'saxes'
import { describe, expect, it } from 'vitest'
import { createExcelImportZip, excelImportZipName, ExcelImportExportError } from './excelImportExport'
import { previewExcelImport, type ExcelImportPreview, type ExcelRuleDraft } from './excelImportRules'
import { excelColumnName, type ExcelTemplateField } from './excelTemplate'
import { readExcelTemplate } from './excelWorkbook'

type Scalar = string | number | null
type ExpectedGroup = {
  key: string
  sheet: string
  headers: string[]
  base: Scalar[]
  rules: Record<string, '文本必填' | [number, number, boolean]>
  pass: number
  reject: number
  cases: { id: string; address: string | null; original: Scalar; value: Scalar; accepted: boolean; row: Scalar[] }[]
}

// Independently authored by the M6.2 reviewer. Keep this fixture unchanged.
const expected = JSON.parse(readFileSync(new URL('../../examples/excel-import/export/manual-expected.json', import.meta.url), 'utf8')) as ExpectedGroup[]

function previewFrom(sheetName: string, headers: readonly string[], values: readonly Scalar[], rules: Record<number, ExcelRuleDraft>) {
  const fields = values.map<ExcelTemplateField>((value, index) => {
    const column = index + 1
    const letters = excelColumnName(column)
    const meta = { column, headerAddress: `${letters}1`, address: `${letters}2`, header: headers[index] }
    if (value === null) return { ...meta, kind: 'empty', value }
    if (typeof value === 'number') return { ...meta, kind: 'number', value }
    return { ...meta, kind: 'text', value }
  })
  const result = previewExcelImport({ source: 'file', template: { sheetName, sampleRow: 2, fields }, rules })
  if (!result.ok) throw new Error('Expected a valid preview')
  return result.preview
}

async function openExport(preview: ExcelImportPreview) {
  return JSZip.loadAsync(await (await createExcelImportZip(preview)).arrayBuffer(), { checkCRC32: true })
}

async function workbookAt(archive: JSZip, name: string) {
  const file = archive.file(name)
  if (!file) throw new Error(`Missing ${name}`)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.async('arraybuffer'))
  return workbook
}

function valuesOf(sheet: Worksheet, row: number, count: number) {
  return Array.from({ length: count }, (_, index) => sheet.getCell(row, index + 1).value)
}

function scanXml(xml: string, open: (tag: SaxesTagPlain) => void, text: (tag: string, value: string) => void, close?: (tag: string) => void) {
  const parser = new SaxesParser()
  const path: string[] = []
  parser.on('opentag', tag => {
    path.push(tag.name)
    open(tag)
  })
  parser.on('text', value => text(path.at(-1) ?? '', value))
  parser.on('closetag', tag => {
    close?.(tag.name)
    path.pop()
  })
  parser.write(xml).close()
}

type StoredCell = { kind: 'text'; stored: string; value: string } | { kind: 'number'; value: number }

// Read the XML for the known one-sheet controls and exports without using ExcelJS's reader.
async function readStoredCells(workbook: ArrayBuffer | Uint8Array) {
  const zip = await JSZip.loadAsync(workbook, { checkCRC32: true })
  const strings: string[] = []
  const sharedStrings = zip.file('xl/sharedStrings.xml')
  if (sharedStrings) {
    scanXml(await sharedStrings.async('string'), tag => { if (tag.name === 'si') strings.push('') }, (tag, value) => {
      if (tag === 't') strings[strings.length - 1] += value
    })
  }

  const cells = new Map<string, StoredCell>()
  let current: { address: string; type?: string; text: string } | undefined
  const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  scanXml(sheet, tag => {
    if (tag.name === 'c') current = { address: tag.attributes.r, type: tag.attributes.t, text: '' }
    if (tag.name === 'f' || tag.name === 'hyperlink') throw new Error(`Unexpected ${tag.name} in exported sheet`)
  }, (tag, value) => {
    if (current && (tag === 'v' || tag === 't')) current.text += value
  }, tag => {
    if (tag !== 'c' || !current) return
    const { address, type, text } = current
    if (type === 's' || type === 'inlineStr') {
      const stored = type === 's' ? strings[Number(text)] : text
      const value = stored.replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      cells.set(address, { kind: 'text', stored, value })
    } else if (text) cells.set(address, { kind: 'number', value: Number(text) })
    current = undefined
  })
  return cells
}

function cellValues(cells: Map<string, StoredCell>) {
  return Array.from(cells, ([address, { kind, value }]) => [address, kind, value])
}

const requiredText = { kind: 'required-text' } as const
const requiredAge = { kind: 'integer', required: true, min: '18', max: '60' } as const
const blankNote = '（空单元格）'

describe('Excel import ZIP', () => {
  it.each(expected)('matches independent rows, types and checklist values for $key', async group => {
    const rules = Object.fromEntries(Object.entries(group.rules).map(([address, rule]) => [address.charCodeAt(0) - 64,
      rule === '文本必填' ? requiredText : { kind: 'integer' as const, min: String(rule[0]), max: String(rule[1]), required: rule[2] },
    ] as const))
    const preview = previewFrom(group.sheet, group.headers, group.base, rules)
    const sourceBefore = structuredClone(preview)
    const archive = await openExport(preview)
    expect(excelImportZipName).toBe('testkit-import.zip')
    expect(Object.values(archive.files).filter(file => !file.dir).map(file => file.name).sort()).toEqual([
      'checklist.xlsx', ...group.cases.map(item => `cases/${item.id}.xlsx`),
    ].sort())
    const checklist = await workbookAt(archive, 'checklist.xlsx')
    expect(checklist.worksheets.map(sheet => sheet.name)).toEqual(['Checklist'])
    const sheet = checklist.worksheets[0]
    expect(sheet.rowCount).toBe(group.cases.length + 1)
    expect(valuesOf(sheet, 1, 10)).toEqual(['编号', '文件名', '测试场景', '修改单元格', '原值', '新值', '预期', '原因', '实际结果', '备注'])
    const outcomes: string[] = []
    for (const [index, item] of group.cases.entries()) {
      const workbook = await workbookAt(archive, `cases/${item.id}.xlsx`)
      expect(workbook.worksheets.map(item => item.name)).toEqual([group.sheet])
      const template = workbook.worksheets[0]
      expect(template.columnCount).toBe(group.headers.length)
      expect(valuesOf(template, 1, group.headers.length)).toEqual(group.headers)
      const values = valuesOf(template, 2, group.headers.length)
      expect(values).toEqual(item.row)
      const differences = values.flatMap((value, column) => value === group.base[column] ? [] : [`${excelColumnName(column + 1)}2`])
      expect(differences).toEqual(item.address ? [item.address] : [])
      const [id, filename, scenario, address, previous, changed, outcome, reason, actual, remarks] = valuesOf(sheet, index + 2, 10)
      expect([id, filename, address, outcome, actual, remarks]).toEqual([
        item.id, `${item.id}.xlsx`, item.address, item.accepted ? '应通过' : '应拒绝', null, null,
      ])
      expect(typeof reason).toBe('string')
      outcomes.push(String(outcome))
      if (item.address) {
        expect([previous, changed]).toEqual([item.original ?? blankNote, item.value ?? blankNote])
        expect(scenario).toContain(group.headers[item.address.charCodeAt(0) - 65])
      } else {
        expect([scenario, previous, changed]).toEqual(['基准', null, null])
      }
    }
    expect([outcomes.filter(x => x === '应通过').length, outcomes.filter(x => x === '应拒绝').length]).toEqual([group.pass, group.reject])
    expect(preview).toEqual(sourceBefore)

    if (group.key === 'department') {
      expect(valuesOf(sheet, 5, 10)).toEqual([
        'X04', 'X04.xlsx', expect.stringContaining('整数边界'), 'C2', 30, 17,
        '应拒绝', expect.stringMatching(/小于下限 18.*\n位置：下限前一位/s), null, null,
      ])
      expect(sheet.getCell('H5').alignment.wrapText).toBe(true)
    }
    if (group.key === 'lower') expect(sheet.getCell('H2').value).toContain('B2 年龄：下限')
    if (group.key === 'single') expect(sheet.getCell('H2').value).toContain('B2 年龄：下限、上限')
    if (group.key === 'zero') {
      expect(sheet.getCell('H2').value).toContain('A2 数量：下限、上限前一位')
      expect(sheet.getCell('H2').value).toContain('B2 年龄：下限、上限前一位')
    }
    if (group.key === 'one') expect(sheet.getCell('H3').value).toContain('导入时可能被跳过')
  })

  it('preserves zero-length text, XML escapes and nonformula strings in a named sheet', async () => {
    const values = ['00123', '', null, ' _x003a_ _x005F_ &amp; &lt;  ', '第一行\r\n\t第二行\u0001', '=1+1', 'https://example.invalid']
    const preview = previewFrom('测试 & 报表', [' 编号 ', '空文本', '真空', '字符', '分行', '=表头', '链接字面量'], values, { 1: requiredText })
    const archive = await openExport(preview)
    const bytes = await archive.file('cases/X01.xlsx')!.async('uint8array')
    const inner = await JSZip.loadAsync(bytes)
    const worksheet = await inner.file('xl/worksheets/sheet1.xml')!.async('string')
    const strings = await inner.file('xl/sharedStrings.xml')!.async('string')
    expect(worksheet).toMatch(/<c r="B2" t="s"><v>\d+<\/v><\/c>/)
    expect(worksheet).not.toContain('r="C2"')
    expect(worksheet).not.toMatch(/<f[\s>]|<hyperlink[\s>]/)
    expect(strings).toContain('<t></t>')
    expect(strings).toContain('_x005F_x003a_ _x005F_x005F_ &amp;amp; &amp;lt;')
    expect(strings).toContain('第一行_x000D_\n\t第二行_x0001_')
    const book = await workbookAt(archive, 'cases/X01.xlsx')
    expect(book.worksheets[0].name).toBe('测试 & 报表')
    expect(valuesOf(book.worksheets[0], 2, values.length)).toEqual(values)
  })

  it.each([
    ['crlf', '\r\n', 'REF_x005F_x0041_x000D_\nNext'],
    ['lf', '\n', 'REF_x0041\nNext'],
  ])('keeps the reviewer %s source intact in X01 and changes only A2 in X02', async (name, newline, raw) => {
    // These are unmodified openpyxl controls from the M6.3 reviewer.
    const source = readFileSync(new URL(`../../examples/excel-import/export/line-endings/${name}.xlsx`, import.meta.url))
    const sourceCells = await readStoredCells(source)
    const remark = `REF_x0041${newline}Next`
    expect(cellValues(sourceCells)).toEqual([
      ['A1', 'text', '工号'], ['B1', 'text', '备注'], ['A2', 'text', '00123'], ['B2', 'text', remark],
    ])
    const template = await readExcelTemplate(new File([new Uint8Array(source)], `${name}.xlsx`))
    const result = previewExcelImport({ source: 'file', template, rules: { 1: requiredText } })
    if (!result.ok) throw new Error('Expected a valid preview')
    const archive = await openExport(result.preview)
    const first = await readStoredCells(await archive.file('cases/X01.xlsx')!.async('arraybuffer'))
    const second = await readStoredCells(await archive.file('cases/X02.xlsx')!.async('arraybuffer'))
    expect(first.get('B2')).toEqual({ kind: 'text', stored: raw, value: remark })
    expect(cellValues(first)).toEqual(cellValues(sourceCells))
    expect(cellValues(second)).toEqual(cellValues(first).filter(([address]) => address !== 'A2'))
    expect(second.get('B2')).toEqual(first.get('B2'))
  })

  it('round trips complete, incomplete and overlapping escape-shaped text at all encoding boundaries', async () => {
    // Expected encoded text is explicit. Decoding must consume each escape only once.
    const cases = [
      ['普通文本', '普通文本'],
      ['REF_x0041\rNext', 'REF_x005F_x0041_x000D_Next'],
      ['REF_x0041\r\nNext', 'REF_x005F_x0041_x000D_\nNext'],
      ['REF_x0041\nNext', 'REF_x0041\nNext'],
      ['REF_x0041\tNext', 'REF_x0041\tNext'],
      ['_xaBcD\u0001', '_x005F_xaBcD_x0001_'],
      ['_x00AF\u007F', '_x005F_x00AF_x007F_'],
      ['_x0041\u0000', '_x005F_x0041_x0000_'],
      ['_x0041\u000B', '_x005F_x0041_x000B_'],
      ['_x0041_\r', '_x005F_x0041__x000D_'],
      ['_x005F_\r', '_x005F_x005F__x000D_'],
      ['_x005f\r', '_x005F_x005f_x000D_'],
      ['_x0041_x0042_', '_x005F_x0041_x005F_x0042_'],
      ['_x0041_x0042\r_x0043\u001F', '_x005F_x0041_x005F_x0042_x000D__x005F_x0043_x001F_'],
      ['_x00412\r _xG041\r _X0041\r _x0041', '_x00412_x000D_ _xG041_x000D_ _X0041_x000D_ _x0041'],
      ['=1+1', '=1+1'],
      ['  \t  ', '  \t  '],
      ['  保留两端  ', '  保留两端  '],
      ['123456789012345678901234567890', '123456789012345678901234567890'],
      ['', ''],
    ] as const
    const values = ['00123', ...cases.map(([value]) => value), null, 0]
    const preview = previewFrom('Data', values.map((_, index) => `字段${index + 1}`), values, { 1: requiredText })
    const archive = await openExport(preview)
    const first = await readStoredCells(await archive.file('cases/X01.xlsx')!.async('arraybuffer'))
    const second = await readStoredCells(await archive.file('cases/X02.xlsx')!.async('arraybuffer'))
    expect(first.get('A2')).toEqual({ kind: 'text', stored: '00123', value: '00123' })
    for (const [index, [value, stored]] of cases.entries()) {
      expect(first.get(`${excelColumnName(index + 2)}2`), JSON.stringify(value)).toEqual({ kind: 'text', stored, value })
    }
    expect(first.has(`${excelColumnName(values.length - 1)}2`)).toBe(false)
    expect(first.get(`${excelColumnName(values.length)}2`)).toEqual({ kind: 'number', value: 0 })
    expect(cellValues(second)).toEqual(cellValues(first).filter(([address]) => address !== 'A2'))
  })

  it('keeps escapes in header, baseline reason, changed scenario, reason and original value', async () => {
    const idHeader = ' 编号_x0041\r\n字段 '
    const ageHeader = '年龄_x00Af\r\n示例'
    const idValue = '  外部_x005F\r\n编号  '
    const preview = previewFrom('Data', [idHeader, ageHeader], [idValue, 18], {
      1: requiredText,
      2: { ...requiredAge, required: false },
    })
    const archive = await openExport(preview)
    const first = await readStoredCells(await archive.file('cases/X01.xlsx')!.async('arraybuffer'))
    const emptyId = await readStoredCells(await archive.file('cases/X02.xlsx')!.async('arraybuffer'))
    expect(first.get('A1')).toEqual({ kind: 'text', stored: ' 编号_x005F_x0041_x000D_\n字段 ', value: idHeader })
    expect(first.get('B1')).toEqual({ kind: 'text', stored: '年龄_x005F_x00Af_x000D_\n示例', value: ageHeader })
    expect(first.get('A2')).toEqual({ kind: 'text', stored: '  外部_x005F_x005F_x000D_\n编号  ', value: idValue })
    expect(cellValues(emptyId)).toEqual(cellValues(first).filter(([address]) => address !== 'A2'))
    const checklist = await readStoredCells(await archive.file('checklist.xlsx')!.async('arraybuffer'))
    expect(checklist.get('C3')).toMatchObject({ kind: 'text', value: `${idHeader} · 必填校验` })
    expect(checklist.get('E3')).toEqual(first.get('A2'))
    expect(checklist.get('F3')).toMatchObject({ kind: 'text', value: blankNote })
    expect(checklist.get('H3')).toMatchObject({ kind: 'text', value: `A2 ${idHeader}为必填，清空后应拒绝。\n位置：必填` })
    expect(checklist.get('H2')).toMatchObject({ kind: 'text', value: `基准行中已配置规则的字段均通过校验。\nB2 ${ageHeader}：下限` })
    expect(['D2', 'E2', 'F2', 'I2', 'J2', 'I3', 'J3'].some(address => checklist.has(address))).toBe(false)
  })

  it('names case X100 and writes its values and checklist coordinates beyond X99', async () => {
    const preview = previewFrom('13列模板', Array.from({ length: 13 }, (_, i) => `年龄${i + 1}`), Array(13).fill(30),
      Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, requiredAge])))
    expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([105, 53, 52])
    const archive = await openExport(preview)
    expect(Object.values(archive.files).filter(file => !file.dir)).toHaveLength(106)
    const before = (await workbookAt(archive, 'cases/X99.xlsx')).worksheets[0]
    const after = (await workbookAt(archive, 'cases/X100.xlsx')).worksheets[0]
    const checklist = (await workbookAt(archive, 'checklist.xlsx')).worksheets[0]
    expect(valuesOf(before, 2, 13)).toEqual([...Array(12).fill(30), 17])
    expect(valuesOf(after, 2, 13)).toEqual([...Array(12).fill(30), 18])
    expect(valuesOf(checklist, 101, 7)).toEqual(['X100', 'X100.xlsx', '年龄13 · 整数边界', 'M2', 30, 18, '应通过'])
  })

  it.each(['a/b', '测试'.repeat(16), "'模板", 'history', '中文\n模板', '_x0041_'])('rejects a sheet name that cannot be written reliably: %j', async name => {
    const preview = previewFrom(name, ['编号'], ['00123'], { 1: requiredText })
    await expect(createExcelImportZip(preview)).rejects.toThrow(ExcelImportExportError)
    await expect(createExcelImportZip(preview)).rejects.toThrow(/工作表.*表名.*改名/s)
  })

  it.each([
    ['过长文本', '已'.repeat(32_768), /B2.*32,767/],
    ['过多换行', '\n'.repeat(254), /B2.*253/],
    ['无效 UTF-16', '\uD800', /B2.*无法保留/],
    ['数字有效位超限', 9_007_199_254_740_991, /B2.*15 位.*文本/],
    ['小数有效位超限', 0.1234567890123456, /B2.*15 位/],
    ['非规格化数', 1e-309, /B2.*数值范围/],
  ])('fails before packaging and reports the actual cell for %s', async (_, value, message) => {
    const preview = previewFrom('人员表', ['编号', '保留列'], ['00123', value], { 1: requiredText })
    await expect(createExcelImportZip(preview)).rejects.toThrow(message)
  })

  it('keeps exact decimal values and integers with trailing zeroes within Excel precision', async () => {
    const numbers = [1_234_567_890_123_450, 0.123456789012345, 1e-29, -13.5, 0]
    const preview = previewFrom('人员表', ['编号', ...numbers.map((_, i) => `数值 ${i}`)], ['00123', ...numbers], { 1: requiredText })
    const archive = await openExport(preview)
    const workbook = await workbookAt(archive, 'cases/X01.xlsx')
    expect(valuesOf(workbook.worksheets[0], 2, numbers.length + 1)).toEqual(['00123', ...numbers])
  })

  it('rejects unexpected paths rather than creating extras or duplicate files', async () => {
    const preview = previewFrom('Data', ['编号'], ['00123'], { 1: requiredText })
    const changed = { ...preview, cases: [...preview.cases.slice(0, 1), { ...preview.cases[1], id: '../checklist' }] }
    await expect(createExcelImportZip(changed)).rejects.toThrow(ExcelImportExportError)
  })

  it('requires a successful preview with a baseline case', async () => {
    const preview = previewFrom('Data', ['编号'], ['00123'], { 1: requiredText })
    await expect(createExcelImportZip({ ...preview, cases: [] })).rejects.toThrow(/基准用例.*重新预览/)
  })

  it('does not start a ZIP for an aborted task', async () => {
    const preview = previewFrom('Data', ['工号', '年龄'], ['00123', 30], { 1: requiredText, 2: requiredAge })
    const signal = AbortSignal.abort(new DOMException('Cancelled', 'AbortError'))
    await expect(createExcelImportZip(preview, signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
