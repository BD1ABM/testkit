import type { ExcelTemplatePreview } from '../lib/excelTemplate'

export const excelImportExample: ExcelTemplatePreview = {
  sheetName: 'Data',
  sampleRow: 2,
  fields: [
    { column: 1, headerAddress: 'A1', address: 'A2', header: '工号', kind: 'text', value: '00123' },
    { column: 2, headerAddress: 'B1', address: 'B2', header: '年龄', kind: 'number', value: 30 },
  ],
}
