import { excelImportExample } from '../data/excelImportExample'
import { generateBoundaries, parseFieldName, parseInteger, parseRange } from './integerBoundaries'
import type { ExcelTemplateCellValue, ExcelTemplateField, ExcelTemplatePreview } from './excelTemplate'

export type ExcelRuleDraft =
  | { kind: 'keep' }
  | { kind: 'required-text' }
  | { kind: 'integer'; required: boolean; min: string; max: string }

export type ExcelExampleDraft = {
  textHeader: string
  textValue: string
  integerHeader: string
  integerValue: string
  min: string
  max: string
}

export type ExcelImportError = {
  column: number
  control: 'header' | 'value' | 'rule' | 'min' | 'max'
  message: string
}

type ExcelImportInput =
  | { source: 'example'; draft: ExcelExampleDraft }
  | { source: 'file'; template: ExcelTemplatePreview; rules: Readonly<Partial<Record<number, ExcelRuleDraft>>> }

type FieldPosition = Pick<ExcelTemplateField, 'column' | 'address' | 'header'>

type ExcelBaseline = Readonly<{
  sheetName: string
  sampleRow: 2
  fields: readonly Readonly<ExcelTemplateField>[]
}>

type CellChange = FieldPosition & { original: ExcelTemplateCellValue; newValue: ExcelTemplateCellValue }

export type ExcelImportCase = {
  id: string
  accepted: boolean
  reason: string
  positions: readonly string[]
} & (
  | { kind: 'baseline'; scenario: '基准'; change: null }
  | { kind: 'empty'; scenario: '必填校验'; change: CellChange }
  | { kind: 'boundary'; scenario: '整数边界'; change: CellChange }
  | { kind: 'fraction'; scenario: '小数类型'; change: CellChange }
)

export type ExcelImportPreview = {
  baseline: ExcelBaseline
  cases: readonly ExcelImportCase[]
  acceptedCount: number
  rejectedCount: number
  baselineMatches: readonly (FieldPosition & { positions: readonly string[] })[]
  singlePointFields: readonly FieldPosition[]
}

type PreviewResult = { ok: true; preview: ExcelImportPreview } | { ok: false; errors: ExcelImportError[] }

type ActiveRule = { kind: 'required-text'; required: true } | { kind: 'integer'; required: boolean; min: number; max: number }

const [exampleText, exampleInteger] = excelImportExample.fields

export function createExcelExampleDraft(): ExcelExampleDraft {
  return {
    textHeader: exampleText.header,
    textValue: String(exampleText.value),
    integerHeader: exampleInteger.header,
    integerValue: String(exampleInteger.value),
    min: '18',
    max: '60',
  }
}

export function createExcelImportRules(template: ExcelTemplatePreview): Record<number, ExcelRuleDraft> {
  return Object.fromEntries(template.fields.map(field => [field.column, { kind: 'keep' }]))
}

function collectRules(fields: readonly ExcelTemplateField[], drafts: Readonly<Partial<Record<number, ExcelRuleDraft>>>) {
  const errors: ExcelImportError[] = []
  const rules = new Map<number, ActiveRule>()
  for (const field of fields) {
    const draft = drafts[field.column]
    if (!draft || draft.kind === 'keep') continue
    if (draft.kind === 'required-text') {
      rules.set(field.column, { kind: 'required-text', required: true })
      continue
    }

    const range = parseRange(draft.min, draft.max)
    if (range.ok) {
      rules.set(field.column, { kind: 'integer', required: draft.required, min: range.min, max: range.max })
      continue
    }

    for (const error of range.errors) {
      const label = error.field === 'min' ? '下限' : '上限'
      const location = `${field.address} ${field.header}`
      const message = error.code === 'REVERSED_RANGE'
        ? `${location}：${error.message}`
        : `${location} ${label}：${error.message}`
      errors.push({ column: field.column, control: error.field, message })
    }
  }

  if (rules.size === 0 && errors.length === 0) {
    errors.push({ column: fields[0].column, control: 'rule', message: '请至少选择一个要测试的字段并设置规则' })
  }
  return { rules, errors }
}

function exampleHeaders(draft: ExcelExampleDraft) {
  const errors: ExcelImportError[] = []
  const text = parseFieldName(draft.textHeader)
  const integer = parseFieldName(draft.integerHeader)
  for (const [field, result] of [[exampleText, text], [exampleInteger, integer]] as const) {
    if (!result.ok) errors.push({ column: field.column, control: 'header', message: `${field.headerAddress}：${result.message}` })
  }
  if (text.ok && integer.ok && text.value === integer.value) {
    const message = `${exampleText.headerAddress}、${exampleInteger.headerAddress} 的列名重复（${text.value}）。请使用不同的列名。`
    errors.push(...[exampleText, exampleInteger].map(field => ({ column: field.column, control: 'header' as const, message })))
  }
  return {
    textHeader: text.ok ? text.value : draft.textHeader,
    integerHeader: integer.ok ? integer.value : draft.integerHeader,
    errors,
  }
}

function sampleValueError(field: ExcelTemplateField, rule: ActiveRule, source: ExcelImportInput['source']): ExcelImportError | undefined {
  const { column, address, header } = field
  const location = `${address} ${header}`
  const control = source === 'example' ? 'value' : 'rule'

  if (rule.kind === 'required-text') {
    const suggestion = source === 'file' ? '请在副本中填写文本后重新导入。' : '请输入非空文本。'
    if (field.kind === 'number') {
      return { column, control, message: `${location}为数值 ${field.value}，文本必填规则需要文本。${suggestion}` }
    }
    if (field.kind === 'empty' || !field.value.trim()) {
      return { column, control, message: `${location}为必填，文本不能为空或全为空白。${suggestion}` }
    }
    if (source === 'example' && /\p{Cc}/u.test(field.value)) {
      return { column, control, message: `${location}不能包含控制字符，例如制表符或换行。` }
    }
    if (source === 'example' && Array.from(field.value).length > 100) {
      return { column, control, message: `${location}最多 100 个 Unicode 码点。` }
    }
    return
  }

  if (field.kind === 'empty') {
    if (rule.required) {
      return { column, control, message: `${location}为必填，当前是真正的空单元格。请在副本中填写整数后重新导入。` }
    }
    return
  }
  if (field.kind === 'text') {
    return { column, control, message: `${location}为文本“${field.value}”，整数规则需要数值，请在副本中改为数字后重新导入。` }
  }
  if (!Number.isInteger(field.value)) {
    return { column, control, message: `${location}为数值 ${field.value}，但不是整数。请在副本中改为整数后重新导入。` }
  }

  if (field.value < rule.min || field.value > rule.max) {
    const below = field.value < rule.min
    const limit = below ? '下限' : '上限'
    const suggestion = source === 'file' ? '或在副本中修改样例后重新导入' : '或修改样例值'
    return {
      column, control: source === 'example' ? 'value' : below ? 'min' : 'max',
      message: `${location}为 ${field.value}，${below ? '低于' : '超过'}${limit} ${below ? rule.min : rule.max}。请更正${limit}，${suggestion}。`,
    }
  }
}

function typedValue(field: Readonly<ExcelTemplateField>): ExcelTemplateCellValue {
  if (field.kind === 'text') return { kind: 'text', value: field.value }
  if (field.kind === 'number') return { kind: 'number', value: field.value }
  return { kind: 'empty', value: null }
}

function positionOf({ column, address, header }: Readonly<ExcelTemplateField>): FieldPosition {
  return { column, address, header }
}

function buildPreview(template: ExcelTemplatePreview, rules: ReadonlyMap<number, ActiveRule>): ExcelImportPreview {
  const baseline: ExcelBaseline = Object.freeze({
    sheetName: template.sheetName,
    sampleRow: template.sampleRow,
    fields: Object.freeze(template.fields.map(field => Object.freeze({ ...field }))),
  })
  const cases: ExcelImportCase[] = [{
    id: 'X01', kind: 'baseline', scenario: '基准', accepted: true,
    reason: '基准行中已配置规则的字段均通过校验。', positions: [], change: null,
  }]
  const baselineMatches: (FieldPosition & { positions: readonly string[] })[] = []
  const singlePointFields: FieldPosition[] = []
  const nextId = () => `X${String(cases.length + 1).padStart(2, '0')}`

  for (const field of baseline.fields) {
    if (!rules.get(field.column)?.required) continue
    cases.push({
      id: nextId(), kind: 'empty', scenario: '必填校验', accepted: false,
      reason: `${field.address} ${field.header}为必填，清空后应拒绝。`, positions: ['必填'],
      change: { ...positionOf(field), original: typedValue(field), newValue: { kind: 'empty', value: null } },
    })
  }

  for (const field of baseline.fields) {
    const rule = rules.get(field.column)
    if (rule?.kind !== 'integer') continue
    const { min, max } = rule
    const position = positionOf(field)
    const original = typedValue(field)
    for (const boundary of generateBoundaries(min, max)) {
      // Boundaries are already unique within one column. A typed baseline match belongs on X01.
      if (original.kind === 'number' && original.value === boundary.value) {
        baselineMatches.push({ ...position, positions: boundary.positions })
        continue
      }
      cases.push({
        id: nextId(), kind: 'boundary', scenario: '整数边界', accepted: boundary.accepted,
        reason: boundary.reason, positions: boundary.positions,
        change: { ...position, original, newValue: { kind: 'number', value: boundary.value } },
      })
    }
    if (min === max) {
      singlePointFields.push(position)
    } else {
      const value = min + 0.5
      cases.push({
        id: nextId(), kind: 'fraction', scenario: '小数类型', accepted: false,
        reason: `数值 ${value} 在范围内，违反整数要求。`, positions: ['范围内小数'],
        change: { ...position, original, newValue: { kind: 'number', value } },
      })
    }
  }

  const acceptedCount = cases.filter(testCase => testCase.accepted).length
  return { baseline, cases, acceptedCount, rejectedCount: cases.length - acceptedCount, baselineMatches, singlePointFields }
}

export function previewExcelImport(input: ExcelImportInput): PreviewResult {
  const fieldErrors: ExcelImportError[] = []
  let template: ExcelTemplatePreview
  let drafts: Readonly<Partial<Record<number, ExcelRuleDraft>>>
  let integerInput: ReturnType<typeof parseInteger> | undefined

  if (input.source === 'example') {
    const { draft } = input
    const headers = exampleHeaders(draft)
    fieldErrors.push(...headers.errors)
    template = {
      sheetName: excelImportExample.sheetName,
      sampleRow: excelImportExample.sampleRow,
      fields: [
        { ...exampleText, header: headers.textHeader, kind: 'text', value: draft.textValue },
        { ...exampleInteger, header: headers.integerHeader, kind: 'empty', value: null },
      ],
    }
    drafts = {
      [exampleText.column]: { kind: 'required-text' },
      [exampleInteger.column]: { kind: 'integer', required: true, min: draft.min, max: draft.max },
    }
  } else {
    template = { ...input.template, fields: [...input.template.fields].sort((left, right) => left.column - right.column) }
    drafts = input.rules
  }

  const { rules, errors } = collectRules(template.fields, drafts)
  fieldErrors.push(...errors)
  if (fieldErrors.length) return { ok: false, errors: fieldErrors.sort((left, right) => left.column - right.column) }

  if (input.source === 'example') {
    integerInput = parseInteger(input.draft.integerValue)
    const field = template.fields[1]
    if (integerInput.ok) {
      template.fields[1] = { ...field, kind: 'number', value: integerInput.value }
    } else {
      const sampleText = input.draft.integerValue.trim()
      const location = `${field.address} ${field.header}${sampleText ? `为“${sampleText}”` : ''}`
      fieldErrors.push({ column: field.column, control: 'value', message: `${location}：${integerInput.message}` })
    }
  }

  for (const field of template.fields) {
    if (input.source === 'example' && field.column === exampleInteger.column && !integerInput?.ok) continue
    const rule = rules.get(field.column)
    if (!rule) continue
    const error = sampleValueError(field, rule, input.source)
    if (error) fieldErrors.push(error)
  }
  if (fieldErrors.length) return { ok: false, errors: fieldErrors.sort((left, right) => left.column - right.column) }
  return { ok: true, preview: buildPreview(template, rules) }
}

export function restoreExcelCaseRow(baseline: ExcelBaseline, testCase: ExcelImportCase): readonly ExcelTemplateField[] {
  const { change } = testCase
  if (!change) return baseline.fields
  return baseline.fields.map(field => field.column === change.column ? { ...field, ...change.newValue } : field)
}
