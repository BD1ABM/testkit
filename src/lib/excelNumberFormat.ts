function matchCondition(value: number, marker: string): boolean | undefined {
  const match = /^\[\s*(<=|>=|<>|=|<|>)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*\]$/i.exec(marker)
  if (!match) return undefined
  const limit = Number(match[2])
  if (!Number.isFinite(limit)) return undefined

  switch (match[1]) {
    case '<': return value < limit
    case '<=': return value <= limit
    case '=': return value === limit
    case '<>': return value !== limit
    case '>=': return value >= limit
    case '>': return value > limit
  }
}

function applicableSections(value: number, format: string): string[][] {
  const sections: string[][] = [[]]
  // Keep literals and modifiers intact so their semicolons do not split a section.
  const tokens = format.match(/"[^"]*"|\\.|[_*].|\[[^\]]*\]|E[+-]|General|./gis) ?? []
  for (const token of tokens) {
    if (token === ';') sections.push([])
    else sections[sections.length - 1].push(token)
  }

  const numericSections = sections.slice(0, 3)
  if (numericSections.at(-1)?.includes('@')) numericSections.pop()
  if (!numericSections.length) return []

  const conditions = numericSections.map(section => section.filter(token => /^\[\s*[<>=]/.test(token)))
  if (conditions.every(markers => markers.length === 0)) {
    if (value < 0) return [numericSections[1] ?? numericSections[0]]
    if (value === 0) return [numericSections[2] ?? numericSections[0]]
    return [numericSections[0]]
  }

  // Excel uses conditions in the first two sections, and an optional unconditioned fallback.
  // When a custom condition cannot be interpreted, look for possible padding in every numeric section.
  const firstUnconditioned = conditions.findIndex(markers => markers.length === 0)
  if (conditions.some((markers, index) => markers.length > (index < 2 ? 1 : 0))
    || (firstUnconditioned !== -1 && conditions.slice(firstUnconditioned + 1).some(markers => markers.length > 0))) {
    return numericSections
  }

  for (const [index, markers] of conditions.entries()) {
    if (!markers.length) return [numericSections[index]]
    const matches = matchCondition(value, markers[0])
    if (matches === undefined) return numericSections
    if (matches) return [numericSections[index]]
  }
  return []
}

function isPlaceholder(token: string | undefined): boolean {
  return token === '0' || token === '#' || token === '?'
}

function sectionMayPad(value: number, section: string[]): boolean {
  const integerEnd = section.findIndex(token => token === '.' || /^e[+-]$/i.test(token))
  const integerPart = integerEnd === -1 ? section : section.slice(0, integerEnd)
  const lastNumberToken = integerPart.map(token => isPlaceholder(token) || /^general$/i.test(token)).lastIndexOf(true)
  const possiblePrefix = lastNumberToken === -1 ? integerPart : integerPart.slice(0, lastNumberToken)
  if (possiblePrefix.some(token => token === '\\0' || token === '*0' || /^"[^1-9]*0/.test(token))) return true

  const firstZero = integerPart.indexOf('0')
  if (firstZero === -1) return false
  const requiredDigits = integerPart.slice(firstZero).filter(isPlaceholder).length
  if (requiredDigits < 2) return false

  // A trailing comma scales the number. Leave complex scaled, fractional and scientific
  // formats with padding placeholders to the user instead of guessing their displayed digits.
  if (section.some((token, index) => token === '/' || /^e[+-]$/i.test(token)
    || (token === ',' && !isPlaceholder(section[index + 1])))) return true

  const percentPlaces = section.filter(token => token === '%').length
  const integer = Math.trunc(Math.abs(value) * 100 ** percentPlaces)
  return !Number.isFinite(integer) || integer < 10 ** (requiredDigits - 1)
}

export function mayPadIntegerPart(value: number, format: string | undefined): boolean {
  if (!format) return false
  return applicableSections(value, format).some(section => sectionMayPad(value, section))
}
