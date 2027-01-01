import { readFile } from 'node:fs/promises'
import ExcelJS, { type Worksheet, type Workbook } from 'exceljs'
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { readExcelTemplate } from './excelWorkbook'

function fileFromBytes(name: string, bytes: Uint8Array): File {
  return new File([Uint8Array.from(bytes)], name)
}

async function fixture(name: string): Promise<File> {
  const bytes = await readFile(new URL(`../../examples/excel-import/${name}`, import.meta.url))
  return fileFromBytes(name, bytes)
}

async function workbookFile(edit: (sheet: Worksheet, workbook: Workbook) => void): Promise<File> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('人员表')
  edit(sheet, workbook)
  const buffer = await workbook.xlsx.writeBuffer()
  return fileFromBytes('template.xlsx', new Uint8Array(buffer))
}

describe('M6.1 acceptance workbooks', () => {
  it('reads the original 01-basic.xlsx and preserves the leading-zero string', async () => {
    const file = await fixture('01-basic.xlsx')
    await expect(readExcelTemplate(file)).resolves.toEqual({
      sheetName: 'Data',
      sampleRow: 2,
      fields: [
        { address: 'A2', headerAddress: 'A1', column: 1, header: '工号', kind: 'text', value: '00123' },
        { address: 'B2', headerAddress: 'B1', column: 2, header: '年龄', kind: 'number', value: 30 },
      ],
    })
  })

  it('reads the original 02-department.xlsx without changing column order', async () => {
    const file = await fixture('02-department.xlsx')
    await expect(readExcelTemplate(file)).resolves.toMatchObject({
      sheetName: 'Data', sampleRow: 2,
      fields: [
        { address: 'A2', header: '工号', kind: 'text', value: '00123' },
        { address: 'B2', header: '部门', kind: 'text', value: '研发' },
        { address: 'C2', header: '年龄', kind: 'number', value: 30 },
      ],
    })
  })

  it.each([
    ['03-duplicate.xlsx', 'DUPLICATE_HEADER', /Data.*B1、C1.*年龄/],
    ['04-empty-header.xlsx', 'MISSING_HEADER', /Data.*B1.*补上 B1/],
    ['05-extra-row.xlsx', 'EXTRA_ROW', /Data.*第 3 行.*A3/],
  ])('reports the original invalid fixture %s at its real location', async (name, code, message) => {
    const file = await fixture(name)
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code, message: expect.stringMatching(message) })
  })
})

describe('M6.1 original XML and data fidelity', () => {
  it.each([
    ['DateISOGeneral.xlsx', /Data.*A2.*日期.*普通文本/],
    ['LargeInt.xlsx', /Data.*A2.*(?:安全整数|精度).*文本/],
    ['ZeroCond.xlsx', /Data.*A2.*(?:前导零|补零).*文本编号/],
    ['ZeroQuoted.xlsx', /Data.*A2.*(?:前导零|补零).*文本编号/],
  ])('rejects the independent %s workbook with a precise location and repair hint', async (name, message) => {
    await expect(readExcelTemplate(await fixture(`read-fix/${name}`))).rejects.toThrow(message)
  })

  it('retains literal ampersand entities stored as str by an external writer', async () => {
    const file = await fixture('read-fix/LiteralAmp.xlsx')
    await expect(readExcelTemplate(file)).resolves.toMatchObject({
      fields: [{ address: 'A2', kind: 'text', value: 'ID&amp;01' }, { address: 'B2', kind: 'number', value: 30 }],
    })
  })

  it('rejects an escaped zero prefix that ExcelJS removes from a format code', async () => {
    const zip = await JSZip.loadAsync(await (await fixture('read-fix/ZeroQuoted.xlsx')).arrayBuffer())
    const styles = 'xl/styles.xml'
    const xml = await zip.file(styles)!.async('string')
    zip.file(styles, xml.replace('&quot;00&quot;000', String.raw`\00`))
    const file = fileFromBytes('escaped-zero.xlsx', await zip.generateAsync({ type: 'uint8array' }))
    await expect(readExcelTemplate(file)).rejects.toMatchObject({
      code: 'PADDED_NUMBER', message: expect.stringMatching(/Data.*A2.*前导零.*文本编号/),
    })
  })

  it('reads the worksheet relationship and preserves mixed text storage in headers and samples', async () => {
    const file = await mixedTextWorkbook()
    await expect(readExcelTemplate(file)).resolves.toMatchObject({
      sheetName: 'Data',
      fields: [
        { address: 'A2', header: 'ID&amp;列', kind: 'text', value: '=1+1' },
        { address: 'B2', header: '部门&组', kind: 'text', value: ' ID&amp;01 & &lt; ' },
        { address: 'C2', header: '标签&lt;', kind: 'text', value: '🚀 & &lt; <strong>' },
        { address: 'D2', header: '空白', kind: 'text', value: '_x0041_\r' },
      ],
    })
  })

  it('rejects a formula with a cached string in the str storage type', async () => {
    const file = await mixedTextWorkbook('<f>1+1</f><v>2</v>')
    await expect(readExcelTemplate(file)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CELL', message: expect.stringMatching(/Data.*A2.*公式.*粘贴为值/),
    })
  })
})

async function mixedTextWorkbook(sampleA2 = '<v>=1+1</v>'): Promise<File> {
  // Author the XML values directly so this fixture never passes through ExcelJS's writer.
  const zip = await JSZip.loadAsync(await (await fixture('read-fix/LiteralAmp.xlsx')).arrayBuffer())
  const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  zip.file('xl/worksheets/sheet37.xml', `<worksheet xmlns="${spreadsheet}"><sheetData>
    <row r="1">
      <c r="A1" t="str"><v>ID&amp;amp;列</v></c>
      <c r="B1" t="inlineStr"><is><t>部门&amp;组</t></is></c>
      <c r="C1" t="s"><v>0</v></c>
      <c r="D1" t="inlineStr"><is><t>空白</t></is></c>
    </row>
    <row r="2">
      <c r="A2" t="str">${sampleA2}</c>
      <c r="B2" t="inlineStr"><is><t xml:space="preserve"> ID&amp;amp;01 &amp; &amp;lt; </t></is></c>
      <c r="C2" t="s"><v>1</v></c>
      <c r="D2" t="inlineStr"><is><t xml:space="preserve">_x005F_x0041_&#13;</t></is></c>
    </row>
  </sheetData></worksheet>`)
  zip.remove('xl/worksheets/sheet1.xml')
  for (const part of ['xl/_rels/workbook.xml.rels', '[Content_Types].xml']) {
    const xml = await zip.file(part)!.async('string')
    zip.file(part, xml.replace('worksheets/sheet1.xml', 'worksheets/sheet37.xml'))
  }
  zip.file('xl/sharedStrings.xml', `<sst xmlns="${spreadsheet}">
    <si><t>标签&amp;lt;</t></si><si><t>&#x1F680; &amp; &amp;lt; &lt;strong&gt;</t></si>
  </sst>`)
  return fileFromBytes('mixed-text.xlsx', await zip.generateAsync({ type: 'uint8array' }))
}

// Reuse the independent XLSX container, and author the changed parts directly as XML.
async function readGapWorkbook({ rows, formatId = 31, code }: {
  rows?: string
  formatId?: number
  code?: string
} = {}): Promise<File> {
  const zip = await JSZip.loadAsync(await (await fixture('read-gaps/Fmt31.xlsx')).arrayBuffer())
  if (rows !== undefined) {
    zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`)
  }
  const stylesPart = 'xl/styles.xml'
  let styles = await zip.file(stylesPart)!.async('string')
  styles = styles.replace('numFmtId="31"', `numFmtId="${formatId}"`)
  if (code !== undefined) {
    styles = styles.replace('<fonts', `<numFmts count="1"><numFmt numFmtId="${formatId}" formatCode="${code}"/></numFmts><fonts`)
  }
  zip.file(stylesPart, styles)
  return fileFromBytes('read-gap.xlsx', await zip.generateAsync({ type: 'uint8array' }))
}

const twoHeaders = '<row r="1"><c r="A1" t="str"><v>工号</v></c><c r="B1" t="str"><v>入职日期</v></c></row>'
const leadingZero = '<c r="A2" t="str"><v>00123</v></c>'

describe('M6.1 built-in numeric format IDs', () => {
  it.each([14, 31, 57])('rejects the same numeric value as a date with built-in format %i', async formatId => {
    const file = formatId === 31 ? await fixture('read-gaps/Fmt31.xlsx') : await readGapWorkbook({ formatId })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CELL', message: expect.stringMatching(/Data.*A2.*日期.*普通文本/),
    })
  })

  it.each([0, 2, 9, 44, 300])('keeps the same value numeric with ordinary or unknown format %i', async formatId => {
    const file = await readGapWorkbook({ formatId })
    await expect(readExcelTemplate(file)).resolves.toMatchObject({
      sheetName: 'Data',
      fields: [
        { address: 'A2', header: '入职日期', kind: 'number', value: 46081 },
        { address: 'B2', header: '年龄', kind: 'number', value: 30 },
      ],
    })
  })

  it('does not treat date-shaped text as a date even under a localized date style', async () => {
    const file = await readGapWorkbook({ rows: `${twoHeaders}<row r="2">${leadingZero}
      <c r="B2" s="1" t="str"><v>2026-02-28</v></c></row>` })
    await expect(readExcelTemplate(file)).resolves.toMatchObject({ fields: [
      { address: 'A2', kind: 'text', value: '00123' },
      { address: 'B2', kind: 'text', value: '2026-02-28' },
    ] })
  })
})

describe('M6.1 cell position without an explicit reference', () => {
  it.each(['explicit', 'implicit'])('identifies the same B2 date with an %s position', async position => {
    let file = await fixture('read-gaps/ImplicitDate.xlsx')
    if (position === 'explicit') {
      const zip = await JSZip.loadAsync(await file.arrayBuffer())
      const part = 'xl/worksheets/sheet1.xml'
      const xml = await zip.file(part)!.async('string')
      zip.file(part, xml.replace('<c t="d">', '<c r="B2" t="d">'))
      file = fileFromBytes('explicit-date.xlsx', await zip.generateAsync({ type: 'uint8array' }))
    }
    await expect(readExcelTemplate(file)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CELL', message: expect.stringMatching(/Data.*B2.*日期.*普通文本/),
    })
  })

  it.each([' r="B2"', ''])('retains the same raw text when the position attribute is %j', async position => {
    const file = await readGapWorkbook({ rows: `${twoHeaders}<row r="2">${leadingZero}
      <c${position} t="str"><v>ID&amp;amp;01 &amp; X</v></c></row>` })
    await expect(readExcelTemplate(file)).resolves.toMatchObject({ fields: [
      { address: 'A2', kind: 'text', value: '00123' },
      { address: 'B2', kind: 'text', value: 'ID&amp;01 & X' },
    ] })
  })

  it.each(['<c/>', '<c r="AA2"/>', '<c r="AA2" s="1"/>'])('counts blank %s and consecutive omissions after a jump to Z', async blank => {
    const columns = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'AA', 'AB', 'AC', 'AD']
    const headings = columns.map(column => `<c r="${column}1" t="str"><v>列${column}</v></c>`).join('')
    const file = await readGapWorkbook({ rows: `<row r="1">${headings}</row><row r="2">${leadingZero}
      <c t="str"><v>T&amp;B</v></c>
      <c r="Z2" t="str"><v>普通 &amp; 文本</v></c>${blank}
      <c t="str"><v>外部&amp;lt;内容</v></c><c><v>123</v></c><c t="str"><v>=1+1</v></c>
    </row>` })
    const { fields } = await readExcelTemplate(file)
    expect(fields).toHaveLength(columns.length)
    expect(fields.slice(0, 3)).toMatchObject([
      { address: 'A2', kind: 'text', value: '00123' },
      { address: 'B2', kind: 'text', value: 'T&B' },
      { address: 'C2', kind: 'empty', value: null },
    ])
    expect(fields.slice(-5)).toMatchObject([
      { address: 'Z2', kind: 'text', value: '普通 & 文本' },
      { address: 'AA2', kind: 'empty', value: null },
      { address: 'AB2', kind: 'text', value: '外部&lt;内容' },
      { address: 'AC2', kind: 'number', value: 123 },
      { address: 'AD2', kind: 'text', value: '=1+1' },
    ])
  })

  it('uses the same inferred position for omitted header references', async () => {
    const file = await readGapWorkbook({ rows: `<row r="1"><c r="A1" t="str"><v>工号</v></c>
      <c t="str"><v>编号&amp;amp;列</v></c></row><row r="2">${leadingZero}
      <c t="str"><v>编号&amp;lt;值</v></c></row>` })
    await expect(readExcelTemplate(file)).resolves.toMatchObject({ fields: [
      { address: 'A2', headerAddress: 'A1', header: '工号', kind: 'text', value: '00123' },
      { address: 'B2', headerAddress: 'B1', header: '编号&amp;列', kind: 'text', value: '编号&lt;值' },
    ] })
  })

  it('preserves literal CDATA text and keeps the following numeric cell in its inferred column', async () => {
    const headers = twoHeaders.replace('</row>', '<c r="C1" t="str"><v>年龄</v></c></row>')
    const file = await readGapWorkbook({ rows: `${headers}<row r="2">${leadingZero}
      <c t="str"><v><![CDATA[ID&amp;01]]></v></c><c><v>30</v></c></row>` })
    await expect(readExcelTemplate(file)).resolves.toMatchObject({ fields: [
      { address: 'A2', kind: 'text', value: '00123' },
      { address: 'B2', kind: 'text', value: 'ID&amp;01' },
      { address: 'C2', kind: 'number', value: 30 },
    ] })
  })

  it.each([
    [31, undefined, /Data.*B2.*日期.*普通文本/],
    [164, 'yyyy-mm-dd', /Data.*B2.*日期.*普通文本/],
    [164, String.raw`\00`, /Data.*B2.*前导零.*文本编号/],
  ])('applies numeric style %i with format code %j at the inferred position', async (formatId, code, message) => {
    const file = await readGapWorkbook({ formatId, code, rows: `${twoHeaders}<row r="2">${leadingZero}
      <c s="1" t="n"><v>46081</v></c></row>` })
    await expect(readExcelTemplate(file)).rejects.toThrow(message)
  })

  it('rejects a formula with a cached string at an inferred position', async () => {
    const file = await readGapWorkbook({ rows: `${twoHeaders}<row r="2">${leadingZero}
      <c t="str"><f>1+1</f><v>2</v></c></row>` })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CELL', message: expect.stringMatching(/Data.*B2.*公式.*粘贴为值/),
    })
  })

  it.each([
    ['a missing anchor', '<c t="str"><v>文本</v></c>'],
    ['an explicit address conflicting with an inferred address', `${leadingZero}<c t="str"><v>甲</v></c><c r="B2" t="str"><v>乙</v></c>`],
  ])('requests a resave when there is %s', async (_name, cells) => {
    const file = await readGapWorkbook({ rows: `${twoHeaders}<row r="2">${cells}</row>` })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({
      code: 'READ_FAILED', message: expect.stringMatching(/另存为普通.*\.xlsx/),
    })
  })
})

describe('template structure and cell types', () => {
  it('keeps zero, empty cells, raw headings, and aliased numeric-looking text', async () => {
    const file = await workbookFile(sheet => {
      sheet.addRows([[' 工号 ', '部门', '年龄', '字面文本'], ['00123', null, 0, '=1+1']])
      sheet.getCell('ZZ50').font = { bold: true }
      sheet.getCell('AA1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } }
      sheet.getCell('AB2').numFmt = '00000'
    })
    await expect(readExcelTemplate(file)).resolves.toMatchObject({ fields: [
      { address: 'A2', header: ' 工号 ', kind: 'text', value: '00123' },
      { address: 'B2', header: '部门', kind: 'empty', value: null },
      { address: 'C2', header: '年龄', kind: 'number', value: 0 },
      { address: 'D2', header: '字面文本', kind: 'text', value: '=1+1' },
    ] })
  })

  it('requires a non-empty baseline below the header row', async () => {
    const file = await workbookFile(sheet => sheet.addRow(['工号', '年龄']))
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'MISSING_SAMPLE', message: expect.stringContaining('第 2 行') })
  })

  it('requires a populated header even after column Z, where data is present', async () => {
    const file = await workbookFile(sheet => {
      sheet.addRow(Array.from({ length: 26 }, (_, i) => `列${i + 1}`))
      sheet.getCell('AA2').value = 0
    })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'MISSING_HEADER', message: expect.stringContaining('AA1') })
  })

  it('compares headings after trimming and reports both actual addresses', async () => {
    const file = await workbookFile(sheet => sheet.addRows([[' 年龄', '年龄 '], [30, 31]]))
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'DUPLICATE_HEADER', message: expect.stringContaining('A1、B1') })
  })

  it('rejects numeric headers', async () => {
    const file = await workbookFile(sheet => sheet.addRows([[123, '年龄'], ['00001', 30]]))
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'INVALID_HEADER', message: expect.stringContaining('A1') })
  })

  it('identifies the first occupied extra cell in row and column order', async () => {
    const file = await workbookFile(sheet => {
      sheet.addRows([['工号', '年龄'], ['00001', 30]])
      sheet.getCell('A3').font = { italic: true }
      sheet.getCell('A7').value = 'another row'
      sheet.getCell('D4').value = 'first extra'
      sheet.getCell('F4').value = 'later'
    })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'EXTRA_ROW', message: expect.stringContaining('第 4 行的 D4') })
  })

  it('rejects merged cells and reports the range', async () => {
    const file = await workbookFile(sheet => {
      sheet.addRows([['工号', '年龄'], ['00001', 30]])
      sheet.mergeCells('A1:B1')
    })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'MERGED_CELLS', message: expect.stringMatching(/人员表.*A1:B1.*取消合并/) })
  })

  it('rejects formulas even when a cached result is available', async () => {
    const file = await workbookFile(sheet => {
      sheet.addRows([['工号', '年龄'], ['00001', 30]])
      sheet.getCell('B2').value = { formula: '15+15', result: 30 }
    })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'UNSUPPORTED_CELL', message: expect.stringMatching(/人员表.*B2.*公式.*粘贴为值/) })
  })

  it('rejects date cells and reports their location', async () => {
    const file = await workbookFile(sheet => sheet.addRows([['工号', '入职日期'], ['00001', new Date('2026-02-28T00:00:00Z')]]))
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'UNSUPPORTED_CELL', message: expect.stringMatching(/人员表.*B2.*日期/) })
  })

  it('rejects a padded number rather than converting its stored value to a string', async () => {
    const file = await workbookFile(sheet => {
      sheet.addRows([['工号', '年龄'], [123, 30]])
      sheet.getCell('A2').numFmt = '00000'
    })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'PADDED_NUMBER', message: expect.stringMatching(/A2.*前导零.*文本编号/) })
  })

  it('retains ordinary numeric values when only the displayed decimal precision differs', async () => {
    const file = await workbookFile(sheet => {
      sheet.addRows([['工号', '比例'], ['00001', 0.123]])
      sheet.getCell('B2').numFmt = '0.00'
    })
    await expect(readExcelTemplate(file)).resolves.toMatchObject({ fields: [
      { address: 'A2', kind: 'text', value: '00001' },
      { address: 'B2', kind: 'number', value: 0.123 },
    ] })
  })

  it('rejects unsupported workbook data types', async () => {
    const file = await workbookFile(sheet => sheet.addRows([['工号', '开启'], ['00001', false]]))
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'UNSUPPORTED_CELL', message: expect.stringContaining('B2') })
  })

  it('requires exactly one worksheet including when an extra worksheet is blank', async () => {
    const file = await workbookFile((sheet, workbook) => {
      sheet.addRows([['工号', '年龄'], ['00001', 30]])
      workbook.addWorksheet('备用')
    })
    await expect(readExcelTemplate(file)).rejects.toMatchObject({ code: 'SHEET_COUNT', message: expect.stringContaining('2 张工作表') })
  })

  it('rejects unsupported file extensions before reading bytes', async () => {
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(0))
    await expect(readExcelTemplate({ name: '01-basic.xls', arrayBuffer })).rejects.toMatchObject({ code: 'FILE_TYPE' })
    expect(arrayBuffer).not.toHaveBeenCalled()
  })

  it('reports a corrupt file and can read a valid workbook afterward', async () => {
    const corrupt = new File(['this is not an Excel workbook'], 'broken.xlsx')
    await expect(readExcelTemplate(corrupt)).rejects.toMatchObject({ code: 'READ_FAILED', message: expect.stringContaining('另存为普通 .xlsx') })
    await expect(readExcelTemplate(await fixture('01-basic.xlsx'))).resolves.toMatchObject({ sheetName: 'Data' })
  })

  it('asks the user to reselect a file when the operating system refuses to read it', async () => {
    const arrayBuffer = vi.fn().mockRejectedValue(new DOMException('Cannot read file', 'NotReadableError'))
    await expect(readExcelTemplate({ name: '01-basic.xlsx', arrayBuffer })).rejects.toMatchObject({
      code: 'FILE_UNAVAILABLE', message: expect.stringContaining('重新选择'),
    })
  })
})
