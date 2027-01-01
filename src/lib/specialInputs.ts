import { specialInputSamples, type SpecialInputCategory, type SpecialInputSample } from '../data/specialInputs'

type SpecialInputDetails = {
  codePoints: string[]
  utf16Length: number
  graphemeCount: number | null
}

export type SpecialInputEntry = SpecialInputSample & SpecialInputDetails & {
  metricLabels: readonly string[]
}

const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : undefined

export function describeSpecialInput(raw: string): SpecialInputDetails {
  const codePoints = Array.from(raw, character => {
    const hex = character.codePointAt(0)!.toString(16).toUpperCase()
    return `U+${hex.padStart(4, '0')}`
  })

  return {
    codePoints,
    utf16Length: raw.length,
    graphemeCount: graphemeSegmenter ? Array.from(graphemeSegmenter.segment(raw)).length : null,
  }
}

export const specialInputEntries: readonly SpecialInputEntry[] = specialInputSamples.map(sample => {
  const details = describeSpecialInput(sample.raw)
  return {
    ...sample,
    ...details,
    metricLabels: [
      `${details.codePoints.length} 个码点`,
      `${details.utf16Length} 个 UTF-16 单元`,
      details.graphemeCount === null ? '感知字符计数不可用' : `${details.graphemeCount} 个感知字符`,
    ],
  }
})

function normalizeSearch(text: string): string {
  return text.normalize('NFC').toLowerCase()
}

export function filterSpecialInputs(
  entries: readonly SpecialInputEntry[],
  query: string,
  category: SpecialInputCategory | null,
): SpecialInputEntry[] {
  const term = normalizeSearch(query.trim())
  return entries.filter(entry => {
    if (category !== null && entry.category !== category) return false
    if (!term) return true

    const fields = [entry.name, entry.codePoints.join(' '), entry.purpose, entry.observation, entry.raw, ...entry.metricLabels]
    return fields.some(field => normalizeSearch(field).includes(term))
  })
}
