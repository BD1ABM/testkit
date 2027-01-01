import { expect, test } from 'vitest'
import fixtures from '../../examples/integer-boundaries.json'
import { generateBoundaries, parseFieldName, parseInteger, parseRange } from './integerBoundaries'

test.each(fixtures)('$id 校验范围及生成结果', (fixture) => {
  const range = parseRange(fixture.min, fixture.max)
  if (fixture.error) {
    expect(range).toMatchObject({
      ok: false,
      errors: [{ field: fixture.id === 'B02-over' ? 'max' : 'min', code: fixture.error }],
    })
    return
  }

  expect(range.ok).toBe(true)
  if (!range.ok) return
  const rows = generateBoundaries(range.min, range.max)
  expect(rows.map(({ value }) => value)).toEqual(fixture.values)
  expect(rows.filter(({ accepted }) => accepted).map(({ value }) => value)).toEqual(
    fixture.accepted,
  )
})

test('同一端点的用例保留所有位置，并按实际数值判断预期', () => {
  expect(generateBoundaries(18, 18)).toEqual([
    { value: 17, positions: ['下限前一位', '上限前一位'], accepted: false, reason: '17 小于下限 18' },
    { value: 18, positions: ['下限', '上限'], accepted: true, reason: '18 同时等于下限和上限' },
    { value: 19, positions: ['下限后一位', '上限后一位'], accepted: false, reason: '19 大于上限 18' },
  ])
})

test('购物车允许买 1～3 件时，2 件同时命中两个位置', () => {
  const rows = generateBoundaries(1, 3)
  expect(rows.map(({ value }) => value)).toEqual([0, 1, 2, 3, 4])
  expect(rows.filter(({ accepted }) => !accepted).map(({ value }) => value)).toEqual([0, 4])
  expect(rows.find(({ value }) => value === 2)?.positions).toEqual(['下限后一位', '上限前一位'])
})

test('两个端点都无效时，按字段顺序返回错误', () => {
  expect(parseRange('', '+1')).toMatchObject({
    ok: false,
    errors: [
      { field: 'min', code: 'REQUIRED' },
      { field: 'max', code: 'INVALID_INTEGER' },
    ],
  })
  expect(parseRange('060', '018')).toMatchObject({
    ok: false,
    errors: [{ field: 'min', code: 'REVERSED_RANGE', message: '最小值不能大于最大值，请检查 60 和 18。' }],
  })
})

test.each(['+12', '1,234', '１８', '1.5', '1e2'])('拒绝整数格式 %s', (text) => {
  expect(parseInteger(text)).toMatchObject({ ok: false, code: 'INVALID_INTEGER' })
})

test('将带有前导零的负零规范为 0', () => {
  expect(parseInteger('  -000  ')).toEqual({ ok: true, value: 0 })
})

test('字段名去除首尾空白，并按 Unicode 码点计算长度', () => {
  const name = '𠮷'.repeat(30)
  expect(parseFieldName(`　${name} `)).toEqual({ ok: true, value: name })
  expect(parseFieldName(name + '字')).toMatchObject({ ok: false, code: 'INVALID_FIELD_NAME' })
})

test.each(['年\t龄', '年\n龄', '年\r龄', '年\u2028龄'])('拒绝含制表符或换行的字段名', (text) => {
  expect(parseFieldName(text)).toMatchObject({ ok: false, code: 'INVALID_FIELD_NAME' })
})

test('拒绝纯空白字段名', () => {
  expect(parseFieldName('　\t\n')).toMatchObject({ ok: false, code: 'REQUIRED' })
})
