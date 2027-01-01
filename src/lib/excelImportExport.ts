import type { Workbook } from 'exceljs'
import { restoreExcelCaseRow, type ExcelImportCase, type ExcelImportPreview } from './excelImportRules'
import { excelColumnName } from './excelTemplate'
import { createZip, type ZipEntry } from './fileDownloads'

export const excelImportZipName = 'testkit-import.zip'

export class ExcelImportExportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExcelImportExportError'
  }
}

type CellValue = string | number | null
type ChecklistRow = [string, string, string, string | null, CellValue, CellValue, string, string, null, null]

const checklistSheetName = 'Checklist'
const checklistHeaders = ['编号', '文件名', '测试场景', '修改单元格', '原值', '新值', '预期', '原因', '实际结果', '备注']
const checklistWidths = [10, 16, 27, 14, 23, 23, 14, 62, 19, 25]
const emptyCellLabel = '（空单元格）'
// With the u flag, a valid surrogate pair is one code point and does not match.
const invalidUnicode = /[\uD800-\uDFFF\uFFFE\uFFFF]/u
const maxExcelNumber = 9.99999999999999e307
const minPositiveExcelNumber = 2 ** -1022
const escapedControlCodes = String.raw`\x00-\x08\x0B-\x1F\x7F`
const escapeSpreadsheetText = new RegExp(`_(?=x[0-9a-fA-F]{4}[_${escapedControlCodes}])|[${escapedControlCodes}]`, 'gu')

function validateSheetName(name: string): void {
  // ExcelJS truncates long names and emits a warning. Reject names it cannot write verbatim.
  if (!name.trim() || name.length > 31 || name.toLowerCase() === 'history' || name.startsWith("'") || name.endsWith("'") ||
    /[*?:/\\[\]\x00-\x1F\x7F]/u.test(name) ||
    invalidUnicode.test(name) || /_x[\da-fA-F]{4}_/.test(name)) {
    throw new ExcelImportExportError(`工作表「${name}」的表名无法可靠保留。请在模板副本中改名并重新导入。`)
  }
}

function validateValue(value: CellValue, sheet: string, address: string): void {
  const location = `工作表「${sheet}」${address}`
  if (typeof value === 'string') {
    if (value.length > 32_767) {
      throw new ExcelImportExportError(`${location} 的文本超过 Excel 的 32,767 字符上限。请在模板或示例中缩短文字，再重新预览。`)
    }
    if ((value.match(/\n/g)?.length ?? 0) > 253) {
      throw new ExcelImportExportError(`${location} 的文本超过 Excel 的 253 个换行上限。请减少换行后重新预览。`)
    }
    if (invalidUnicode.test(value)) {
      throw new ExcelImportExportError(`${location} 含有无法保留的 Unicode 字符。请在模板或示例中更换该字符，再重新预览。`)
    }
  }

  if (typeof value === 'number') {
    const magnitude = Math.abs(value)
    if (!Number.isFinite(value) || magnitude > maxExcelNumber || (magnitude > 0 && magnitude < minPositiveExcelNumber)) {
      throw new ExcelImportExportError(`${location} 超出 Excel 的数值范围。请在模板副本中按文本录入该值，再重新导入。`)
    }
    if (Number(value.toPrecision(15)) !== value) {
      throw new ExcelImportExportError(`${location} 的数值需要超过 15 位有效数字，Excel 可能丢失精度。请在模板副本中按文本录入，再重新导入。`)
    }
  }
}

function encodeValue(value: CellValue): CellValue {
  if (typeof value !== 'string') return value
  // A control's escape starts with an underscore, which can complete a preceding literal _xHHHH prefix.
  // Match only original characters so newly emitted escapes are never processed again.
  return value.replace(escapeSpreadsheetText, character => {
    const hex = character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')
    return `_x${hex}_`
  })
}

function makeChecklistRows(preview: ExcelImportPreview): ChecklistRow[] {
  const originalFilledCount = preview.baseline.fields.filter(field => field.kind !== 'empty').length
  const baselinePositions = preview.baselineMatches.map(match => `${match.address} ${match.header}：${match.positions.join('、')}`)
  return preview.cases.map((testCase, index) => {
    const { change, id } = testCase
    if (id !== `X${String(index + 1).padStart(2, '0')}`) {
      throw new ExcelImportExportError('用例编号不连续或无效。请重新预览后再下载。')
    }

    const reasons = [testCase.reason]
    if (testCase.positions.length) reasons.push(`位置：${testCase.positions.join('、')}`)
    if (!change) reasons.push(...baselinePositions)
    if (originalFilledCount === 1 && change?.newValue.kind === 'empty') {
      reasons.push('测试文件的数据行全为空，导入时可能被跳过。请记录实际结果。')
    }
    return [
      id, `${id}.xlsx`, change ? `${change.header} · ${testCase.scenario}` : testCase.scenario,
      change?.address ?? null, change ? change.original.value ?? emptyCellLabel : null,
      change ? change.newValue.value ?? emptyCellLabel : null,
      testCase.accepted ? '应通过' : '应拒绝', reasons.join('\n'), null, null,
    ]
  })
}

function validateExport(preview: ExcelImportPreview, checklistRows: readonly ChecklistRow[]): void {
  const { baseline, cases } = preview
  validateSheetName(baseline.sheetName)
  for (const field of baseline.fields) {
    validateValue(field.header, baseline.sheetName, field.headerAddress)
    validateValue(field.value, baseline.sheetName, field.address)
  }
  for (const { change } of cases) {
    if (change) validateValue(change.newValue.value, baseline.sheetName, change.address)
  }
  for (const [rowIndex, row] of checklistRows.entries()) {
    for (const [columnIndex, value] of row.entries()) {
      validateValue(value, checklistSheetName, `${excelColumnName(columnIndex + 1)}${rowIndex + 2}`)
    }
  }
}

async function writeCaseWorkbook(workbook: Workbook, preview: ExcelImportPreview, testCase: ExcelImportCase): Promise<ArrayBuffer> {
  const { baseline } = preview
  const sheet = workbook.addWorksheet(baseline.sheetName)
  for (const field of restoreExcelCaseRow(baseline, testCase)) {
    sheet.getCell(field.headerAddress).value = encodeValue(field.header)
    // The header defines the full width, including a trailing blank or completely empty sample row.
    if (field.kind !== 'empty') sheet.getCell(field.address).value = encodeValue(field.value)
  }
  return workbook.xlsx.writeBuffer({ useSharedStrings: true })
}

async function writeChecklistWorkbook(workbook: Workbook, rows: readonly ChecklistRow[]): Promise<ArrayBuffer> {
  const sheet = workbook.addWorksheet(checklistSheetName, { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = checklistWidths.map(width => ({ width }))
  const headers = sheet.addRow(checklistHeaders)
  headers.font = { bold: true }
  for (const values of rows) {
    const row = sheet.addRow(values.map(encodeValue))
    row.getCell(8).alignment = { vertical: 'top', wrapText: true }
  }
  return workbook.xlsx.writeBuffer({ useSharedStrings: true, useStyles: true })
}

export async function createExcelImportZip(preview: ExcelImportPreview, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted()
  if (preview.cases[0]?.kind !== 'baseline') {
    throw new ExcelImportExportError('找不到有效的基准用例。请重新预览后再下载。')
  }
  const rows = makeChecklistRows(preview)
  validateExport(preview, rows)

  const { default: ExcelJS } = await import('exceljs')
  signal?.throwIfAborted()

  const entries: ZipEntry[] = []
  for (const testCase of preview.cases) {
    const data = await writeCaseWorkbook(new ExcelJS.Workbook(), preview, testCase)
    signal?.throwIfAborted()
    entries.push({ name: `cases/${testCase.id}.xlsx`, data })
  }
  const checklist = await writeChecklistWorkbook(new ExcelJS.Workbook(), rows)
  signal?.throwIfAborted()
  entries.push({ name: 'checklist.xlsx', data: checklist })

  const zip = await createZip(entries)
  signal?.throwIfAborted()
  return zip
}
