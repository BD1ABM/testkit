import { describe, expect, it } from 'vitest'
import { validateExcelTemplate } from './excelTemplate'

function previewValue(value: number | string, numberFormat?: string) {
  return validateExcelTemplate({
    sheetName: 'Data',
    cells: [
      { row: 1, column: 1, value: '样例值' },
      { row: 2, column: 1, value, numberFormat },
    ],
  }).fields[0]
}

describe('Excel template numeric fidelity', () => {
  it.each([Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER])('retains the safe integer boundary %s', value => {
    expect(previewValue(value)).toMatchObject({ kind: 'number', value })
  })

  it.each([Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1])('rejects the unsafe integer %s', value => {
    expect(() => previewValue(value)).toThrow(expect.objectContaining({
      code: 'UNSAFE_INTEGER',
      message: expect.stringMatching(/Data.*A2.*安全整数.*精度.*原始来源.*文本/),
    }))
  })

  it.each(['9007199254740993', '-9007199254740993', '00123'])('keeps the full text value %s', value => {
    expect(previewValue(value, '00000')).toMatchObject({ kind: 'text', value })
  })

  it.each([
    [123, '00000'],
    [123, '"00"000'],
    [123, '[>=1000]0;[<1000]00000'],
    [123, '[>=1000]0;[<unknown]00000'],
    [123, '"0;"000;0'],
    [123, '\\0\\0000'],
    [-123, '0;[Red](00000);0'],
    [0, '0;[Red](0);000'],
    [1, '00#'],
    [123000, '00000,'],
  ])('reports possible leading zeros for %s with format %s', (value, format) => {
    expect(() => previewValue(value, format)).toThrow(expect.objectContaining({
      code: 'PADDED_NUMBER',
      message: expect.stringMatching(/Data.*A2.*前导零.*文本编号/),
    }))
  })

  it.each([
    [0.123, '0.00'],
    [0.035, '0.00%'],
    [-12.34, '#,##0.00;[Red](#,##0.00)'],
    [0, '0;(0);"-"'],
    [0, '0;00000'],
    [-42.5, '"¥"#,##0.00;[Red]("¥"#,##0.00)'],
    [1500, '[>=1000]0;[<1000]00000'],
    [12345, '00000'],
    [123, '0.00" 2020"'],
    [30, '0;00000;00000;"00"@'],
    [-123, '"0;"000;0'],
  ])('keeps the number %s with format %s', (value, format) => {
    expect(previewValue(value, format)).toMatchObject({ kind: 'number', value })
  })
})
