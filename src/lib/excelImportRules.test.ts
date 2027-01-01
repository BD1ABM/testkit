import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { createExcelExampleDraft, createExcelImportRules, previewExcelImport, restoreExcelCaseRow, type ExcelRuleDraft } from './excelImportRules'
import { excelColumnName, type ExcelTemplateField, type ExcelTemplatePreview } from './excelTemplate'
import { readExcelTemplate } from './excelWorkbook'

const textRule = { kind: 'required-text' } as const
const requiredAge = { kind: 'integer', required: true, min: '18', max: '60' } as const

function resultOf(input: Parameters<typeof previewExcelImport>[0]) {
  const result = previewExcelImport(input)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error('Expected valid configuration')
  return result.preview
}

function issuesOf(input: Parameters<typeof previewExcelImport>[0]) {
  const result = previewExcelImport(input)
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error('Expected validation issues')
  expect(result).not.toHaveProperty('preview')
  return result.errors
}

function exampleWith(changes: Partial<ReturnType<typeof createExcelExampleDraft>> = {}) {
  return { source: 'example' as const, draft: { ...createExcelExampleDraft(), ...changes } }
}

function fromFile(template: ExcelTemplatePreview, rules: Partial<Record<number, ExcelRuleDraft>>) {
  return { source: 'file' as const, template, rules }
}

async function fixture(name: string) {
  const bytes = await readFile(new URL(`../../examples/excel-import/${name}`, import.meta.url))
  return readExcelTemplate(new File([new Uint8Array(bytes)], name))
}

function template(values: readonly (string | number | null)[]): ExcelTemplatePreview {
  const fields = values.map<ExcelTemplateField>((value, index) => {
    const column = index + 1
    const letters = excelColumnName(column)
    const meta = { column, headerAddress: `${letters}1`, address: `${letters}2`, header: `字段${column}` }
    if (value === null) return { ...meta, kind: 'empty', value }
    if (typeof value === 'number') return { ...meta, kind: 'number', value }
    return { ...meta, kind: 'text', value }
  })
  return { sheetName: 'Data', sampleRow: 2, fields }
}

type CasePreview = ReturnType<typeof resultOf>

function expectChangedRow(
  preview: CasePreview, index: number, address: string | null,
  value: { kind: string; value: unknown } | null,
) {
  const baseline = preview.baseline.fields
  const row = restoreExcelCaseRow(preview.baseline, preview.cases[index])
  expect(row.map(({ address, headerAddress, header, column }) => [address, headerAddress, header, column])).toEqual(
    baseline.map(({ address, headerAddress, header, column }) => [address, headerAddress, header, column]),
  )
  const differences = row.filter((cell, offset) => cell.kind !== baseline[offset].kind || cell.value !== baseline[offset].value)
  expect(differences.map(cell => cell.address)).toEqual(address === null ? [] : [address])
  if (value !== null) expect(differences[0]).toMatchObject(value)
  return row
}

function expectDefaults(preview: CasePreview, ageAddress: 'B2' | 'C2') {
  expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([10, 5, 5])
  expect(preview.cases.map(c => [c.id, c.change?.address ?? null, c.change?.newValue.kind ?? null, c.change?.newValue.value ?? null, c.accepted])).toEqual([
    ['X01', null, null, null, true],
    ['X02', 'A2', 'empty', null, false],
    ['X03', ageAddress, 'empty', null, false],
    ['X04', ageAddress, 'number', 17, false],
    ['X05', ageAddress, 'number', 18, true],
    ['X06', ageAddress, 'number', 19, true],
    ['X07', ageAddress, 'number', 59, true],
    ['X08', ageAddress, 'number', 60, true],
    ['X09', ageAddress, 'number', 61, false],
    ['X10', ageAddress, 'number', 18.5, false],
  ])
  expect(preview.cases.map(c => c.reason)).toEqual([
    expect.stringContaining('基准'), expect.stringMatching(/A2.*工号.*必填/), expect.stringMatching(new RegExp(`${ageAddress}.*年龄.*必填`)),
    expect.stringContaining('小于下限 18'), expect.stringContaining('等于下限'), expect.stringContaining('18～60'),
    expect.stringContaining('18～60'), expect.stringContaining('等于上限'), expect.stringContaining('大于上限 60'),
    expect.stringMatching(/范围内.*违反整数要求/),
  ])
  expect(preview.cases[3].change?.original).toEqual({ kind: 'number', value: 30 })
  for (const [index, address, value] of [
    [0, null, null], [1, 'A2', { kind: 'empty', value: null }], [2, ageAddress, { kind: 'empty', value: null }],
    [3, ageAddress, { kind: 'number', value: 17 }], [4, ageAddress, { kind: 'number', value: 18 }],
    [5, ageAddress, { kind: 'number', value: 19 }], [6, ageAddress, { kind: 'number', value: 59 }],
    [7, ageAddress, { kind: 'number', value: 60 }], [8, ageAddress, { kind: 'number', value: 61 }],
    [9, ageAddress, { kind: 'number', value: 18.5 }],
  ] as const) {
    const row = expectChangedRow(preview, index, address, value)
    if (ageAddress === 'C2') expect(row[1]).toEqual({ column: 2, headerAddress: 'B1', address: 'B2', header: '部门', kind: 'text', value: '研发' })
  }
}

describe('M6.2 cases from built-in and real templates', () => {
  it('generates the ten default cases with a genuine empty cell and independent changes', () => {
    const preview = resultOf(exampleWith())
    expect(preview.baseline).toMatchObject({ sheetName: 'Data', sampleRow: 2, fields: [
      { column: 1, headerAddress: 'A1', address: 'A2', header: '工号', kind: 'text', value: '00123' },
      { column: 2, headerAddress: 'B1', address: 'B2', header: '年龄', kind: 'number', value: 30 },
    ] })
    expectDefaults(preview, 'B2')
  })

  it.each([['01-basic.xlsx', 2, 'B2'], ['02-department.xlsx', 3, 'C2']] as const)('places each change in its actual column in %s', async (file, column, address) => {
    const source = await fixture(file)
    const rules = { [column]: requiredAge, 1: textRule }
    const before = structuredClone({ source, rules })
    const preview = resultOf(fromFile(source, rules))
    expectDefaults(preview, address)
    expect(preview.baseline.fields).toEqual(before.source.fields)
    expect({ source, rules }).toEqual(before)
    expect(preview).toEqual(resultOf(fromFile(source, rules)))
    expect(preview.baseline.fields[0]).not.toBe(source.fields[0])
    source.fields[0].header = '后续草稿编辑'
    expect(preview.baseline.fields[0].header).toBe('工号')
  })

  it('merges the baseline at the lower endpoint into X01', () => {
    const preview = resultOf(exampleWith({ integerValue: '18' }))
    expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([9, 4, 5])
    expect(preview.baselineMatches).toEqual([{ column: 2, address: 'B2', header: '年龄', positions: ['下限'] }])
    expect(preview.cases.slice(3).map(c => c.change?.newValue.value)).toEqual([17, 19, 59, 60, 61, 18.5])
  })

  it('keeps two endpoint positions and omits the fractional candidate for a single-point range', () => {
    const preview = resultOf(exampleWith({ integerValue: '18', min: '18', max: '18' }))
    expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([5, 1, 4])
    expect(preview.baselineMatches).toEqual([{ column: 2, address: 'B2', header: '年龄', positions: ['下限', '上限'] }])
    expect(preview.singlePointFields).toEqual([{ column: 2, address: 'B2', header: '年龄' }])
    expect(preview.cases.map(c => [c.change?.address ?? null, c.change?.newValue.value ?? null])).toEqual([
      [null, null], ['A2', null], ['B2', null], ['B2', 17], ['B2', 19],
    ])
  })

  it('creates keep-only drafts and generates only the selected required-text cases', async () => {
    const source = await fixture('02-department.xlsx')
    const rules = createExcelImportRules(source)
    expect(rules).toEqual({ 1: { kind: 'keep' }, 2: { kind: 'keep' }, 3: { kind: 'keep' } })
    expect(issuesOf(fromFile(source, rules))).toEqual([{ column: 1, control: 'rule', message: '请至少选择一个要测试的字段并设置规则' }])
    rules[1] = textRule
    const preview = resultOf(fromFile(source, rules))
    expect(preview.cases.map(c => [c.id, c.change?.address, c.accepted])).toEqual([['X01', undefined, true], ['X02', 'A2', false]])
    expect(createExcelImportRules(source)[1]).toEqual({ kind: 'keep' })
  })

  it('creates 8 cases with an optional true empty age and never generates a second empty case', async () => {
    const source = await fixture('rule-preview/MissingAge.xlsx')
    const optional = { ...requiredAge, required: false }
    expect(issuesOf(fromFile(source, { 2: requiredAge }))).toEqual([expect.objectContaining({ column: 2, control: 'rule', message: expect.stringMatching(/B2.*必填.*空单元格/) })])
    const preview = resultOf(fromFile(source, { 2: optional }))
    expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([8, 5, 3])
    expect(preview.cases.slice(1).map(c => c.change?.newValue.value)).toEqual([17, 18, 19, 59, 60, 61, 18.5])
    expect(preview.cases.slice(1).every(c => c.change?.original.kind === 'empty')).toBe(true)
  })

  it('orders the two zero columns independently even when the rules were entered in reverse', async () => {
    const source = await fixture('rule-preview/TwoZeros.xlsx')
    const zeroRange = { kind: 'integer', required: true, min: '0', max: '1' } as const
    const rules: Partial<Record<number, ExcelRuleDraft>> = {}
    rules[2] = zeroRange
    rules[1] = zeroRange
    const preview = resultOf(fromFile(source, rules))
    expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([11, 3, 8])
    expect(preview.baselineMatches.map(f => [f.address, f.positions])).toEqual([
      ['A2', ['下限', '上限前一位']], ['B2', ['下限', '上限前一位']],
    ])
    expect(preview.cases.map(c => [c.id, c.change?.address ?? null, c.change?.newValue.value ?? null])).toEqual([
      ['X01', null, null], ['X02', 'A2', null], ['X03', 'B2', null], ['X04', 'A2', -1], ['X05', 'A2', 1],
      ['X06', 'A2', 2], ['X07', 'A2', 0.5], ['X08', 'B2', -1], ['X09', 'B2', 1], ['X10', 'B2', 2], ['X11', 'B2', 0.5],
    ])
  })

  it('keeps both matched positions for a negative baseline and adds its fractional type case last', () => {
    const preview = resultOf(fromFile(template([-2]), { 1: { kind: 'integer', min: '-3', max: '-1', required: false } }))
    expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([6, 3, 3])
    expect(preview.baselineMatches[0].positions).toEqual(['下限后一位', '上限前一位'])
    expect(preview.cases.slice(1).map(c => c.change?.newValue.value)).toEqual([-4, -3, -1, 0, -2.5])
  })

  it('preserves four unrelated typed values for every Combined0 case', async () => {
    const source = await fixture('rule-preview/Combined0.xlsx')
    const preview = resultOf(fromFile(source, { 5: { kind: 'integer', min: '0', max: '1', required: true } }))
    expect([preview.cases.length, preview.acceptedCount, preview.rejectedCount]).toEqual([6, 2, 4])
    expect(preview.cases.slice(1).map(c => [c.change?.address, c.change?.newValue.value])).toEqual([
      ['E2', null], ['E2', -1], ['E2', 1], ['E2', 2], ['E2', 0.5],
    ])
    for (const item of preview.cases) expect(restoreExcelCaseRow(preview.baseline, item).slice(0, 4)).toMatchObject([
      { column: 1, address: 'A2', header: '工号', kind: 'text', value: '00123' },
      { column: 2, address: 'B2', header: '部门', kind: 'empty', value: null },
      { column: 3, address: 'C2', header: '入职日期', kind: 'number', value: 46081 },
      { column: 4, address: 'D2', header: '编号', kind: 'text', value: 'ID&amp;01' },
    ])
  })

  it('accepts outmost candidates, tracks AA coordinates, and numbers cases past X99', () => {
    const source = template(Array<number>(27).fill(0))
    const rules = Object.fromEntries(source.fields.map(({ column }) => [column,
      { kind: 'integer', min: '-999999999', max: '999999999', required: false } as const,
    ]))
    const preview = resultOf(fromFile(source, rules))
    expect(preview.cases).toHaveLength(190)
    expect(preview.cases.slice(98, 101).map(c => c.id)).toEqual(['X99', 'X100', 'X101'])
    expect(preview.cases.slice(-7).map(c => [c.change?.address, c.change?.newValue.value])).toEqual([
      ['AA2', -1000000000], ['AA2', -999999999], ['AA2', -999999998], ['AA2', 999999998],
      ['AA2', 999999999], ['AA2', 1000000000], ['AA2', -999999998.5],
    ])
  })
})

describe('M6.2 configuration and baseline validation', () => {
  it.each([
    [{ textHeader: '  ' }, 1, 'header', /A1.*字段名/],
    [{ integerHeader: '年\t龄' }, 2, 'header', /B1.*制表符/],
    [{ textHeader: '🙂'.repeat(31) }, 1, 'header', /A1.*30 个 Unicode 码点/],
    [{ integerValue: '61' }, 2, 'value', /B2.*年龄.*61.*超过上限 60/],
    [{ integerValue: '18.5' }, 2, 'value', /B2.*年龄.*18\.5.*整数/],
    [{ min: '61' }, 2, 'min', /B2.*最小值不能大于最大值/],
    [{ max: '  ' }, 2, 'max', /B2.*上限.*整数/],
    [{ textValue: 'id\tcode' }, 1, 'value', /A2.*控制字符/],
    [{ textValue: 'id\ncode' }, 1, 'value', /A2.*控制字符/],
    [{ textValue: '🙂'.repeat(101) }, 1, 'value', /A2.*100 个 Unicode 码点/],
    [{ textValue: '   ' }, 1, 'value', /A2.*必填/],
  ] as const)('rejects invalid built-in settings or values %j', (changes, column, control, message) => {
    expect(issuesOf(exampleWith(changes))).toEqual([expect.objectContaining({ column, control, message: expect.stringMatching(message) })])
  })

  it('marks both duplicate normalized headers and handles configuration errors before sample validation', () => {
    const found = issuesOf(exampleWith({ textHeader: ' 年龄 ', integerValue: '非法' }))
    expect(found.map(e => [e.column, e.control])).toEqual([[1, 'header'], [2, 'header']])
    expect(found.every(e => /A1.*B1.*年龄/.test(e.message))).toBe(true)
  })

  it('reports both invalid limit inputs before validating any read-only sample', () => {
    const errors = issuesOf(fromFile(template([null]), { 1: { kind: 'integer', required: true, min: '', max: '30.5' } }))
    expect(errors).toEqual([
      expect.objectContaining({ column: 1, control: 'min', message: expect.stringMatching(/A2.*下限.*请输入整数/) }),
      expect.objectContaining({ column: 1, control: 'max', message: expect.stringMatching(/A2.*上限.*请输入整数/) }),
    ])
  })

  it.each(['=1+1', ' 00123 ', '🙂'.repeat(100)])('keeps built-in text verbatim and parses numeric input 030 independently', textValue => {
    const example = createExcelExampleDraft()
    const preview = resultOf(exampleWith({ textValue, textHeader: ' 工号 ', integerValue: ' 030 ' }))
    expect(preview.baseline.fields).toMatchObject([
      { header: '工号', kind: 'text', value: textValue }, { kind: 'number', value: 30 },
    ])
    expect(createExcelExampleDraft()).toEqual(example)
  })

  it('uses renamed example fields in both error messages and the modified cell', () => {
    expect(issuesOf(exampleWith({ integerHeader: '年限', integerValue: '61' }))[0].message).toMatch(/B2.*年限.*61.*上限 60/)
    expect(resultOf(exampleWith({ integerHeader: '年限' })).cases[3].change).toMatchObject({ address: 'B2', header: '年限' })
  })

  it('reports the imported address, value, upper limit and correction when the baseline is too large', async () => {
    const source = await fixture('02-department.xlsx')
    const rules = { 1: textRule, 3: { ...requiredAge, max: '25' } }
    expect(issuesOf(fromFile(source, rules))).toEqual([expect.objectContaining({ column: 3, control: 'max', message: expect.stringMatching(/C2 年龄为 30，超过上限 25.*更正上限.*重新导入/) })])
    rules[3].max = '60'
    expectDefaults(resultOf(fromFile(source, rules)), 'C2')
  })

  it.each(['+1', '1.5', '1e2', '３０', '1,000', '1000000000'])(`rejects invalid integer limit %s rather than correcting it`, max => {
    expect(issuesOf(fromFile(template(['00123', 30]), { 2: { ...requiredAge, max } }))).toEqual([expect.objectContaining({ column: 2, control: 'max' })])
  })

  it.each(['30', '030', '', '   '])('keeps imported text type %j separate from number and null even for optional rules', value => {
    const source = template(['00123', value])
    source.fields[1].header = '年龄'
    expect(issuesOf(fromFile(source, { 2: { ...requiredAge, required: false } }))).toEqual([expect.objectContaining({
      column: 2, control: 'rule', message: `B2 年龄为文本“${value}”，整数规则需要数值，请在副本中改为数字后重新导入。`,
    })])
  })

  it('applies the integer type error to the actual WrongType workbook', async () => {
    const source = await fixture('rule-preview/WrongType.xlsx')
    expect(issuesOf(fromFile(source, { 2: requiredAge }))).toEqual([{
      column: 2, control: 'rule', message: 'B2 年龄为文本“30”，整数规则需要数值，请在副本中改为数字后重新导入。',
    }])
  })

  it('rejects a numeric fraction as a baseline without converting it to an integer', () => {
    expect(issuesOf(fromFile(template([18.5]), { 1: requiredAge }))).toEqual([expect.objectContaining({
      column: 1, control: 'rule', message: expect.stringMatching(/A2.*18\.5.*不是整数.*重新导入/),
    })])
  })

  it('retains imported columns and their values beyond the editable example constraints', () => {
    const source = template([' ', '  前导零  ', '🙂'.repeat(101), ' 00123 '])
    source.fields[1].header = `  ${'长'.repeat(31)}  `
    const preview = resultOf(fromFile(source, { 2: textRule, 3: textRule }))
    expect(preview.baseline.fields).toEqual(source.fields)
    expect(preview.cases.map(c => c.change?.address)).toEqual([undefined, 'B2', 'C2'])
    expect(issuesOf(fromFile(source, { 1: textRule }))[0].message).toMatch(/A2.*必填/)
  })

  it('keeps the exact whitespace, literal formula-like text, emptiness, and zero from Mixed', async () => {
    const source = await fixture('rule-preview/Mixed.xlsx')
    const preview = resultOf(fromFile(source, { 1: textRule }))
    expect(preview.baseline.fields).toMatchObject([
      { address: 'A2', header: ' 工号 ', kind: 'text', value: '00123' },
      { address: 'B2', kind: 'number', value: 0 }, { address: 'C2', kind: 'empty', value: null },
      { address: 'D2', kind: 'text', value: '=1+1' }, expect.anything(), { address: 'F2', kind: 'text', value: '   ' },
    ])
    expect(issuesOf(fromFile(source, { 6: textRule }))[0]).toMatchObject({ column: 6, control: 'rule', message: expect.stringMatching(/F2.*必填/) })
  })

  it.each([null, 0])('requires actual nonblank text and never coerces %j', value => {
    const errors = issuesOf(fromFile(template([value]), { 1: textRule }))
    expect(errors).toEqual([expect.objectContaining({ column: 1, control: 'rule', message: expect.stringMatching(/A2.*文本.*重新导入/) })])
  })

  it('does not validate hidden parameters or fields that have been switched back to keep', () => {
    const source = template(['00123', '030', '   '])
    const ignored = { kind: 'keep' as const, min: '坏参数', max: '', required: true }
    const preview = resultOf(fromFile(source, { 1: textRule, 2: ignored, 3: ignored }))
    expect(preview.baseline.fields).toEqual(source.fields)
    expect(preview.cases).toHaveLength(2)
  })
})
