import { mayPadIntegerPart } from './excelNumberFormat'

export type ExcelTemplateCellValue =
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'empty'; value: null }

export type ExcelTemplateField = {
  address: string
  headerAddress: string
  column: number
  header: string
} & ExcelTemplateCellValue

export type ExcelTemplatePreview = {
  sheetName: string
  sampleRow: 2
  fields: ExcelTemplateField[]
}

type ExcelTemplateErrorCode =
  | 'FILE_TYPE'
  | 'FILE_UNAVAILABLE'
  | 'LOADER_UNAVAILABLE'
  | 'READ_FAILED'
  | 'SHEET_COUNT'
  | 'MERGED_CELLS'
  | 'EXTRA_ROW'
  | 'MISSING_HEADER'
  | 'INVALID_HEADER'
  | 'DUPLICATE_HEADER'
  | 'MISSING_SAMPLE'
  | 'UNSUPPORTED_CELL'
  | 'UNSAFE_INTEGER'
  | 'PADDED_NUMBER'

export class ExcelTemplateError extends Error {
  readonly code: ExcelTemplateErrorCode

  constructor(code: ExcelTemplateErrorCode, message: string) {
    super(message)
    this.name = 'ExcelTemplateError'
    this.code = code
  }
}

type TemplateSourceCell = {
  row: 1 | 2
  column: number
  value: unknown
  numberFormat?: string
  hasBuiltInDateFormat?: boolean
}

export type ExcelTemplateSource = {
  sheetName: string
  cells: readonly TemplateSourceCell[]
  firstMerge?: string
  firstExtraData?: { row: number; address: string }
}

export function excelColumnName(column: number): string {
  let letters = ''
  while (column > 0) {
    column -= 1
    letters = String.fromCharCode(65 + column % 26) + letters
    column = Math.floor(column / 26)
  }
  return letters
}

function readCellValue(value: unknown, location: string, hasBuiltInDateFormat = false): ExcelTemplateCellValue {
  if (value == null) return { kind: 'empty', value: null }
  if (typeof value === 'string') return { kind: 'text', value }
  if (value instanceof Date || (hasBuiltInDateFormat && typeof value === 'number')) {
    throw new ExcelTemplateError('UNSUPPORTED_CELL', `${location} 是日期。请先将此单元格转换为普通文本后重试。`)
  }
  if (typeof value === 'number' && Number.isFinite(value)) return { kind: 'number', value }
  if (typeof value === 'object' && ('formula' in value || 'sharedFormula' in value)) {
    throw new ExcelTemplateError('UNSUPPORTED_CELL', `${location} 含公式。请先复制该单元格并粘贴为值后重试。`)
  }
  throw new ExcelTemplateError('UNSUPPORTED_CELL', `${location} 的类型暂不支持。请将此单元格改为普通文本、数值或空单元格。`)
}

export function validateExcelTemplate(source: ExcelTemplateSource): ExcelTemplatePreview {
  const { sheetName, cells, firstMerge, firstExtraData } = source
  const sheet = `工作表「${sheetName}」`
  if (firstMerge) {
    throw new ExcelTemplateError('MERGED_CELLS', `${sheet} ${firstMerge} 含合并单元格。请取消合并并补齐对应列后重试。`)
  }
  if (firstExtraData) {
    const { row, address } = firstExtraData
    throw new ExcelTemplateError('EXTRA_ROW', `${sheet}第 ${row} 行的 ${address} 还有数据。请使用只含一条样例的副本。`)
  }

  const headers = new Map<number, TemplateSourceCell>()
  const sample = new Map<number, TemplateSourceCell>()
  let lastColumn = 0
  for (const cell of cells) {
    if (cell.value == null) continue
    const row = cell.row === 1 ? headers : sample
    row.set(cell.column, cell)
    lastColumn = Math.max(lastColumn, cell.column)
  }

  if (lastColumn === 0) {
    throw new ExcelTemplateError('MISSING_HEADER', `${sheet}没有可读取的表头。请从 A1 开始填写列名，并在第 2 行填入一条样例。`)
  }

  const fields: ExcelTemplateField[] = []
  const headerAddresses = new Map<string, string>()
  for (let column = 1; column <= lastColumn; column += 1) {
    const letters = excelColumnName(column)
    const headerAddress = `${letters}1`
    const headerValue = readCellValue(headers.get(column)?.value, `${sheet} ${headerAddress}`)
    if (headerValue.kind === 'number') {
      throw new ExcelTemplateError('INVALID_HEADER', `${sheet} ${headerAddress} 的表头必须是文本。请把该格改为文本列名。`)
    }

    const header = headerValue.value ?? ''
    const normalized = header.trim()
    if (!normalized) {
      throw new ExcelTemplateError('MISSING_HEADER', `${sheet} ${headerAddress} 缺少表头。请补上 ${headerAddress} 的列名。`)
    }
    const previousAddress = headerAddresses.get(normalized)
    if (previousAddress) {
      throw new ExcelTemplateError('DUPLICATE_HEADER', `${sheet} ${previousAddress}、${headerAddress} 的表头重复（${normalized}）。请使用不同的列名。`)
    }
    headerAddresses.set(normalized, headerAddress)

    const address = `${letters}2`
    const cell = sample.get(column)
    const location = `${sheet} ${address}`
    const sampleValue = readCellValue(cell?.value, location, cell?.hasBuiltInDateFormat)
    if (sampleValue.kind === 'number') {
      const { value } = sampleValue
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
        throw new ExcelTemplateError('UNSAFE_INTEGER', `${location} 的值超出 JavaScript 安全整数范围，精度可能已丢失。请从原始来源按文本重新录入完整编号后重试。`)
      }
      if (mayPadIntegerPart(value, cell?.numberFormat)) {
        throw new ExcelTemplateError('PADDED_NUMBER', `${location} 的数字格式可能添加前导零，无法保证保留显示的编号。请将该格改为文本编号并重新输入完整值。`)
      }
    }
    fields.push({ address, headerAddress, column, header, ...sampleValue })
  }

  if (fields.every(field => field.value === null || field.value === '')) {
    throw new ExcelTemplateError('MISSING_SAMPLE', `${sheet}第 2 行为空。请在表头下方补充一条基准样例。`)
  }
  return { sheetName, sampleRow: 2, fields }
}
