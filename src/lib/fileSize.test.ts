import { expect, test } from 'vitest'
import { createAsciiTextBytes, fileSizeUnits, getBoundaryFiles, parseFileSize, type FileSizeUnit } from './fileSize'

const conversions = [
  ['B', 5],
  ['KB', 5_000],
  ['MB', 5_000_000],
  ['KiB', 5_120],
  ['MiB', 5_242_880],
] as const satisfies readonly [FileSizeUnit, number][]

test('按产品顺序提供五种大小单位', () => {
  expect(fileSizeUnits).toEqual(['B', 'KB', 'MB', 'KiB', 'MiB'])
})

test.each(conversions)('精确计算 5 %s 的字节数', (unit, bytes) => {
  expect(parseFileSize('5', unit)).toEqual({ ok: true, bytes })
})

test('允许前导零及首尾空白，保留 1 字节最小值', () => {
  expect(parseFileSize(' 001 ', 'B')).toEqual({ ok: true, bytes: 1 })
})

test.each(['', ' \t'])('拒绝空大小 %j', text => {
  expect(parseFileSize(text, 'MiB')).toMatchObject({ ok: false, code: 'REQUIRED' })
})

test.each(['0', '000', '-1', '1.5', '+1', '1e2', '1,000', '５', '1 MB'])('拒绝非十进制正整数 %j', text => {
  expect(parseFileSize(text, 'MiB')).toMatchObject({ ok: false, code: 'INVALID_SIZE' })
})

test('接受 10 MiB 及其精确字节值，拒绝超过上限的输入', () => {
  expect(parseFileSize('10', 'MiB')).toEqual({ ok: true, bytes: 10_485_760 })
  expect(parseFileSize('10485760', 'B')).toEqual({ ok: true, bytes: 10_485_760 })
  expect(parseFileSize('10485761', 'B')).toMatchObject({ ok: false, code: 'OUT_OF_RANGE' })
  expect(parseFileSize('11', 'MiB')).toMatchObject({ ok: false, code: 'OUT_OF_RANGE' })
  expect(parseFileSize('9'.repeat(400), 'B')).toMatchObject({ ok: false, code: 'OUT_OF_RANGE' })
})

test('5 MiB 边界文件的名称、顺序与预期匹配 PRD', () => {
  expect(getBoundaryFiles(5_242_880)).toMatchObject([
    { id: 'below', name: 'below-5242879B.txt', bytes: 5_242_879, accepted: true },
    { id: 'limit', name: 'limit-5242880B.txt', bytes: 5_242_880, accepted: true },
    { id: 'above', name: 'above-5242881B.txt', bytes: 5_242_881, accepted: false },
  ])
})

test('边界包保留 0 字节空文件，最大输入允许生成额外 1 字节', () => {
  expect(getBoundaryFiles(1).map(file => file.bytes)).toEqual([0, 1, 2])
  expect(getBoundaryFiles(10_485_760).map(file => file.bytes)).toEqual([10_485_759, 10_485_760, 10_485_761])
})

test.each([0, 1, 2, 10_485_761])('生成 %i 字节的 ASCII 内容且没有额外字节', size => {
  const content = createAsciiTextBytes(size)
  expect(content.byteLength).toBe(size)
  expect(content.every(byte => byte === 0x41)).toBe(true)
})

test('程序化调用超出有效范围时不分配文本缓冲区', () => {
  expect(() => getBoundaryFiles(0)).toThrow(RangeError)
  expect(() => getBoundaryFiles(10_485_761)).toThrow(RangeError)
  for (const size of [-1, 1.5, Number.NaN, 10_485_762]) {
    expect(() => createAsciiTextBytes(size)).toThrow(RangeError)
  }
})
