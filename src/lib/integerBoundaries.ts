const MAX_BOUND = 999_999_999

type InputError<Code extends string> = {
  ok: false
  code: Code
  message: string
}

type InputResult<Value, Code extends string> = { ok: true; value: Value } | InputError<Code>

type IntegerErrorCode = 'REQUIRED' | 'INVALID_INTEGER' | 'OUT_OF_RANGE'
type FieldNameErrorCode = 'REQUIRED' | 'INVALID_FIELD_NAME'

type RangeInputError = {
  field: 'min' | 'max'
  code: IntegerErrorCode | 'REVERSED_RANGE'
  message: string
}

type RangeResult =
  | { ok: true; min: number; max: number }
  | { ok: false; errors: RangeInputError[] }

export type BoundaryRow = {
  value: number
  positions: string[]
  accepted: boolean
  reason: string
}

export function parseFieldName(text: string): InputResult<string, FieldNameErrorCode> {
  const value = text.trim()
  if (!value) return { ok: false, code: 'REQUIRED', message: '请输入字段名。' }
  if (/[\t\n\v\f\r\u0085\u2028\u2029]/.test(value)) {
    return { ok: false, code: 'INVALID_FIELD_NAME', message: '字段名不能包含制表符或换行。' }
  }
  if ([...value].length > 30) {
    return { ok: false, code: 'INVALID_FIELD_NAME', message: '字段名最多 30 个 Unicode 码点。' }
  }
  return { ok: true, value }
}

export function parseInteger(text: string): InputResult<number, IntegerErrorCode> {
  const normalized = text.trim()
  if (!normalized) return { ok: false, code: 'REQUIRED', message: '请输入整数。' }
  if (!/^-?[0-9]+$/.test(normalized)) {
    return { ok: false, code: 'INVALID_INTEGER', message: '请输入整数，例如 18 或 -3。' }
  }

  const value = Number(normalized)
  if (value < -MAX_BOUND || value > MAX_BOUND) {
    return { ok: false, code: 'OUT_OF_RANGE', message: '请输入 -999999999～999999999 之间的整数。' }
  }
  return { ok: true, value: value === 0 ? 0 : value }
}

export function parseRange(minText: string, maxText: string): RangeResult {
  const min = parseInteger(minText)
  const max = parseInteger(maxText)

  if (!min.ok || !max.ok) {
    const errors: RangeInputError[] = []
    if (!min.ok) errors.push({ field: 'min', code: min.code, message: min.message })
    if (!max.ok) errors.push({ field: 'max', code: max.code, message: max.message })
    return { ok: false, errors }
  }

  if (min.value > max.value) {
    return {
      ok: false,
      errors: [
        {
          field: 'min',
          code: 'REVERSED_RANGE',
          message: `最小值不能大于最大值，请检查 ${min.value} 和 ${max.value}。`,
        },
      ],
    }
  }

  return { ok: true, min: min.value, max: max.value }
}

function explainValue(value: number, min: number, max: number): string {
  if (value < min) return `${value} 小于下限 ${min}`
  if (value > max) return `${value} 大于上限 ${max}`
  if (value === min && value === max) return `${value} 同时等于下限和上限`
  if (value === min) return `${value} 等于下限`
  if (value === max) return `${value} 等于上限`
  return `${value} 位于 ${min}～${max} 之间`
}

export function generateBoundaries(min: number, max: number): BoundaryRow[] {
  const candidates = [
    [min - 1, '下限前一位'],
    [min, '下限'],
    [min + 1, '下限后一位'],
    [max - 1, '上限前一位'],
    [max, '上限'],
    [max + 1, '上限后一位'],
  ] as const
  const byValue = new Map<number, string[]>()
  for (const [value, position] of candidates) {
    const positions = byValue.get(value) ?? []
    positions.push(position)
    byValue.set(value, positions)
  }
  return [...byValue.entries()]
    .sort(([left], [right]) => left - right)
    .map(([value, positions]) => ({
      value,
      positions,
      accepted: value >= min && value <= max,
      reason: explainValue(value, min, max),
    }))
}
