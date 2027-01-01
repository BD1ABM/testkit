import type { Worksheet } from 'exceljs'
import { ExcelTemplateError, excelColumnName, validateExcelTemplate, type ExcelTemplatePreview, type ExcelTemplateSource } from './excelTemplate'
import type { WorksheetCorrections } from './excelWorksheetXml'

type ExcelFile = Pick<File, 'name' | 'arrayBuffer'>

function collectWorksheet(worksheet: Worksheet, source: WorksheetCorrections): ExcelTemplateSource {
  const cells = new Map<string, ExcelTemplateSource['cells'][number]>()
  let firstExtraData: ExcelTemplateSource['firstExtraData']

  for (const [address, value] of source.cells) {
    const { row, col } = worksheet.getCell(address).fullAddress
    if (row === 1 || row === 2) {
      cells.set(address, { row, column: col, value })
    }
  }

  worksheet.eachRow((row, number) => {
    if (firstExtraData) return
    row.eachCell((cell, column) => {
      const value = cell.value
      if (value == null) return

      if (number === 1 || number === 2) {
        const correctedColumn = source.shiftedColumns.get(cell.address) ?? column
        const address = `${excelColumnName(correctedColumn)}${number}`
        // Preserve rich text, hyperlinks, and other structured values from ExcelJS.
        if (!cells.has(address) || typeof value === 'object') {
          const numberFormat = source.numberFormats.get(address) ?? cell.numFmt
          cells.set(address, {
            row: number, column: correctedColumn, value, numberFormat,
            hasBuiltInDateFormat: source.builtInDateCells.has(address),
          })
        }
      } else if (!firstExtraData) {
        firstExtraData = { row: number, address: cell.address }
      }
    })
  })

  return {
    sheetName: source.sheetName,
    cells: [...cells.values()],
    firstMerge: worksheet.hasMerges ? worksheet.model.merges[0] : undefined,
    firstExtraData,
  }
}

export async function readExcelTemplate(file: ExcelFile): Promise<ExcelTemplatePreview> {
  if (!/\.xlsx$/i.test(file.name)) {
    throw new ExcelTemplateError('FILE_TYPE', '请选择 .xlsx 文件。其他格式请先用 Excel 另存为普通 .xlsx。')
  }

  const bytes = await file.arrayBuffer().catch(() => {
    throw new ExcelTemplateError('FILE_UNAVAILABLE', '无法访问此本地文件。请确认文件仍可打开，然后重新选择。')
  })
  const [{ default: ExcelJS }, { readWorksheetCorrections }] = await Promise.all([
    import('exceljs'),
    import('./excelWorksheetXml'),
  ]).catch(() => {
    throw new ExcelTemplateError('LOADER_UNAVAILABLE', 'Excel 读取组件未能加载。请刷新页面后重试。')
  })
  const workbook = new ExcelJS.Workbook()
  try {
    await workbook.xlsx.load(bytes)

    const { worksheets } = workbook
    if (worksheets.length === 0) {
      throw new ExcelTemplateError('SHEET_COUNT', '工作簿没有可读的工作表。请保留一张工作表并另存为普通 .xlsx 后重试。')
    }
    if (worksheets.length !== 1) {
      throw new ExcelTemplateError('SHEET_COUNT', `工作簿含 ${worksheets.length} 张工作表。请在副本中只保留一张工作表后重新导入。`)
    }

    const worksheet = worksheets[0]
    const corrections = await readWorksheetCorrections(bytes, worksheet.id)
    return validateExcelTemplate(collectWorksheet(worksheet, corrections))
  } catch (error) {
    if (error instanceof ExcelTemplateError) throw error
    throw new ExcelTemplateError('READ_FAILED', '无法读取此工作簿。请用 Excel 另存为普通 .xlsx 后重试。')
  }
}
