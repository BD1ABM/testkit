export const fileSizeUnits = ['B', 'KB', 'MB', 'KiB', 'MiB'] as const
export type FileSizeUnit = typeof fileSizeUnits[number]

const bytesPerUnit: Record<FileSizeUnit, number> = {
  B: 1,
  KB: 1_000,
  MB: 1_000_000,
  KiB: 1_024,
  MiB: 1_048_576,
}

export const maxFileSizeBytes = 10 * bytesPerUnit.MiB

type FileSizeErrorCode = 'REQUIRED' | 'INVALID_SIZE' | 'OUT_OF_RANGE'

export type FileSizeResult =
  | { ok: true; bytes: number }
  | { ok: false; code: FileSizeErrorCode; message: string }

export function parseFileSize(text: string, unit: FileSizeUnit): FileSizeResult {
  const value = text.trim()
  if (!value) return { ok: false, code: 'REQUIRED', message: '请输入文件大小，例如 5。' }
  const amount = Number(value)
  if (!/^[0-9]+$/.test(value) || amount === 0) {
    return { ok: false, code: 'INVALID_SIZE', message: '请输入十进制正整数，例如 5。' }
  }

  const bytes = amount * bytesPerUnit[unit]
  if (!Number.isSafeInteger(bytes) || bytes > maxFileSizeBytes) {
    return { ok: false, code: 'OUT_OF_RANGE', message: '上限不能超过 10,485,760 字节（10 MiB）。' }
  }
  return { ok: true, bytes }
}

const boundaryOffsets = [
  { id: 'below', offset: -1, purpose: '检查比上限少 1 字节的文件。' },
  { id: 'limit', offset: 0, purpose: '检查恰好达到上限的文件。' },
  { id: 'above', offset: 1, purpose: '检查超过上限 1 字节的文件。' },
] as const

export type BoundaryFile = {
  id: typeof boundaryOffsets[number]['id']
  name: string
  bytes: number
  accepted: boolean
  purpose: string
}

export function getBoundaryFiles(limit: number): BoundaryFile[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > maxFileSizeBytes) {
    throw new RangeError('边界文件的上限须为 1～10,485,760 字节。')
  }

  return boundaryOffsets.map(({ id, offset, purpose }) => {
    const bytes = limit + offset
    return {
      id,
      name: `${id}-${bytes}B.txt`,
      bytes,
      accepted: bytes <= limit,
      purpose,
    }
  })
}

export function createAsciiTextBytes(bytes: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(bytes) || bytes < 0 || bytes > maxFileSizeBytes + 1) {
    throw new RangeError('TXT 内容须为 0～10,485,761 字节。')
  }
  return new Uint8Array(bytes).fill(0x41)
}
