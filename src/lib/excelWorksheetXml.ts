import JSZip from 'jszip'
import { SaxesParser, type SaxesTagNS } from 'saxes'
import { excelColumnName } from './excelTemplate'

const spreadsheetNamespaces = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
])
const documentRelationshipNamespaces = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
])
const packageRelationshipNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships'
// The zh-tw / zh-cn date and time entries in the Open XML NumberingFormat table.
const localizedDateFormatIds = new Set([27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58])

type CellCorrection = string | Date | { formula: string }
type CellSource = CellCorrection | { sharedString: number }

export type WorksheetCorrections = {
  sheetName: string
  cells: ReadonlyMap<string, CellCorrection>
  numberFormats: ReadonlyMap<string, string>
  builtInDateCells: ReadonlySet<string>
  shiftedColumns: ReadonlyMap<string, number>
}

function isSpreadsheetTag(tag: SaxesTagNS | undefined, name: string) {
  return tag?.local === name && spreadsheetNamespaces.has(tag.uri)
}

type XmlEvents = {
  open?: (tag: SaxesTagNS, path: readonly SaxesTagNS[]) => void
  close?: (tag: SaxesTagNS, path: readonly SaxesTagNS[]) => void
  text?: (value: string, path: readonly SaxesTagNS[], fromCdata: boolean) => void
}

function scanXml(xml: string, events: XmlEvents) {
  const parser = new SaxesParser({ xmlns: true })
  const path: SaxesTagNS[] = []
  parser.on('opentag', tag => {
    path.push(tag)
    events.open?.(tag, path)
  })
  parser.on('closetag', tag => {
    events.close?.(tag, path)
    path.pop()
  })
  parser.on('text', value => events.text?.(value, path, false))
  parser.on('cdata', value => events.text?.(value, path, true))
  parser.write(xml).close()
}

async function readPart(zip: JSZip, path?: string) {
  const entry = path && zip.file(path)
  if (!entry) throw new Error('Missing workbook part')
  return entry.async('string')
}

function resolveWorkbookTarget(target: string) {
  const parts: string[] = []
  const path = target.startsWith('/') ? target : `xl/${target}`
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

async function locateSheetParts(zip: JSZip, worksheetId: number) {
  const [workbook, relationships] = await Promise.all([
    readPart(zip, 'xl/workbook.xml'),
    readPart(zip, 'xl/_rels/workbook.xml.rels'),
  ])
  let sheetName: string | undefined
  let relationshipId: string | undefined
  scanXml(workbook, {
    open(tag, path) {
      if (!isSpreadsheetTag(tag, 'sheet') || !isSpreadsheetTag(path.at(-2), 'sheets')) return
      if (Number(tag.attributes.sheetId?.value) !== worksheetId) return
      sheetName = tag.attributes.name?.value
      relationshipId = Object.values(tag.attributes).find(attribute =>
        attribute.local === 'id' && documentRelationshipNamespaces.has(attribute.uri),
      )?.value
    },
  })
  if (sheetName === undefined || !relationshipId) throw new Error('Missing workbook sheet reference')

  let worksheet: string | undefined
  let sharedStrings: string | undefined
  let styles: string | undefined
  scanXml(relationships, {
    open(tag, path) {
      if (path.length !== 2 || tag.local !== 'Relationship' || tag.uri !== packageRelationshipNamespace) return
      const { Id, Target, TargetMode, Type } = tag.attributes
      if (!Target || TargetMode?.value === 'External') return
      if (Id?.value === relationshipId && Type?.value.endsWith('/worksheet')) {
        worksheet = resolveWorkbookTarget(Target.value)
      }
      if (Type?.value.endsWith('/sharedStrings')) {
        sharedStrings = resolveWorkbookTarget(Target.value)
      }
      if (Type?.value.endsWith('/styles')) {
        styles = resolveWorkbookTarget(Target.value)
      }
    },
  })
  return { sheetName, worksheet, sharedStrings, styles }
}

// SpreadsheetML strings can use escapes for characters XML cannot store directly.
function readSpreadsheetText(value: string) {
  return value.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

type PendingCell = {
  column: number
  explicitAddress: boolean
  type?: string
  style?: string
  value?: string
  formula?: string
  formulaType?: string
  inlineText?: string
  richText?: boolean
  hasExcelJsText?: boolean
}

function cellSource(cell: PendingCell): CellSource | undefined {
  if (cell.formula !== undefined) return { formula: cell.formula }
  if (cell.type === 'd' && cell.value) return new Date(cell.value)
  if (cell.type === 'str' && cell.value !== undefined) return readSpreadsheetText(cell.value)
  if (cell.type === 'inlineStr' && !cell.richText && cell.inlineText !== undefined) {
    return readSpreadsheetText(cell.inlineText)
  }
  if (cell.type === 's' && cell.value) {
    const index = cell.value.trim()
    if (!/^\d+$/.test(index)) throw new Error('Invalid shared-string index')
    return { sharedString: Number(index) }
  }
}

function explicitColumn(reference: string, row: number): number {
  const address = /^([A-Z]{1,3})(\d+)$/.exec(reference)
  if (!address || Number(address[2]) !== row) throw new Error('Conflicting cell address')
  let column = 0
  for (const letter of address[1]) column = column * 26 + letter.charCodeAt(0) - 64
  return column
}

function occupiesExcelJsColumn(cell: PendingCell): boolean {
  // ExcelJS ignores CDATA and skips cells left without a value, formula, or nonzero style.
  return Boolean(cell.hasExcelJsText || cell.richText || cell.formulaType || Number(cell.style))
}

function readRowCells(xml: string) {
  const sources = new Map<string, CellSource>()
  const numericStyles = new Map<string, number>()
  const shiftedColumns = new Map<string, number>()
  const seenRows = new Set<number>()
  const columns = new Set<number>()
  const modelColumns = new Set<number>()
  let row = 0
  let previousColumn = 0
  let previousModelColumn = 0
  let cell: PendingCell | undefined
  scanXml(xml, {
    open(tag, path) {
      if (path.length === 3 && isSpreadsheetTag(tag, 'row') && isSpreadsheetTag(path[1], 'sheetData')) {
        row = Number(tag.attributes.r?.value)
        if (row === 1 || row === 2) {
          if (seenRows.has(row)) throw new Error('Conflicting worksheet row')
          seenRows.add(row)
        }
        previousColumn = 0
        previousModelColumn = 0
        columns.clear()
        modelColumns.clear()
      }
      if ((row === 1 || row === 2) && path.length === 4 && isSpreadsheetTag(tag, 'c') &&
        isSpreadsheetTag(path[2], 'row') && isSpreadsheetTag(path[1], 'sheetData')) {
        const { r, t, s } = tag.attributes
        if (!r && !previousColumn) throw new Error('Cell address has no anchor')
        const column = r ? explicitColumn(r.value, row) : previousColumn + 1
        if (column > 16384 || columns.has(column)) throw new Error('Conflicting cell column')
        columns.add(column)
        previousColumn = column
        cell = { column, explicitAddress: Boolean(r), type: t?.value, style: s?.value }
      }
      if (!cell) return
      if (path.length === 5 && isSpreadsheetTag(tag, 'f')) {
        cell.formula = ''
        cell.formulaType = tag.attributes.t?.value
      }
      if (path.length === 5 && isSpreadsheetTag(tag, 'v')) cell.value = ''
      if (path.length === 6 && isSpreadsheetTag(path[4], 'is')) {
        if (isSpreadsheetTag(tag, 't')) cell.inlineText = ''
        if (isSpreadsheetTag(tag, 'r')) cell.richText = true
      }
    },
    text(value, path, fromCdata) {
      if (!cell) return
      const tag = path.at(-1)
      if (path.length === 5 && isSpreadsheetTag(tag, 'f')) cell.formula = (cell.formula ?? '') + value
      else if (path.length === 5 && isSpreadsheetTag(tag, 'v')) cell.value = (cell.value ?? '') + value
      else if (path.length === 6 && isSpreadsheetTag(path[4], 'is') && isSpreadsheetTag(tag, 't')) {
        cell.inlineText = (cell.inlineText ?? '') + value
      } else return
      if (!fromCdata && value) cell.hasExcelJsText = true
    },
    close(tag, path) {
      if (!cell || path.length !== 4 || !isSpreadsheetTag(tag, 'c')) return
      const address = `${excelColumnName(cell.column)}${row}`
      if (occupiesExcelJsColumn(cell)) {
        if (!cell.explicitAddress && !previousModelColumn) throw new Error('Cell has no ExcelJS address')
        const modelColumn = cell.explicitAddress ? cell.column : previousModelColumn + 1
        if (modelColumns.has(modelColumn)) throw new Error('Conflicting ExcelJS cell column')
        modelColumns.add(modelColumn)
        previousModelColumn = modelColumn
        if (modelColumn !== cell.column) shiftedColumns.set(`${excelColumnName(modelColumn)}${row}`, cell.column)
      }
      const value = cellSource(cell)
      if (value === undefined && cell.value && !cell.hasExcelJsText) throw new Error('Cell content is missing from ExcelJS')
      if (value !== undefined) sources.set(address, value)
      const style = cell.style ?? '0'
      if (row === 2 && cell.formula === undefined && (cell.type === undefined || cell.type === 'n') &&
        cell.value?.trim() && /^\d+$/.test(style)) {
        numericStyles.set(address, Number(style))
      }
      cell = undefined
    },
  })
  return { sources, numericStyles, shiftedColumns }
}

function readSharedText(xml: string, indices: ReadonlySet<number>) {
  const shared = new Map<number, string>()
  let index = -1
  let text: string | undefined
  let richText = false
  scanXml(xml, {
    open(tag, path) {
      if (path.length === 2 && isSpreadsheetTag(tag, 'si') && isSpreadsheetTag(path[0], 'sst')) {
        index += 1
        text = undefined
        richText = false
      }
      if (path.length !== 3 || !indices.has(index)) return
      if (isSpreadsheetTag(tag, 't')) text = ''
      if (isSpreadsheetTag(tag, 'r')) richText = true
    },
    text(value, path) {
      if (path.length === 3 && text !== undefined && isSpreadsheetTag(path[2], 't')) text += value
    },
    close(tag, path) {
      if (path.length === 2 && isSpreadsheetTag(tag, 'si') && text !== undefined && !richText) {
        shared.set(index, readSpreadsheetText(text))
      }
    },
  })
  return shared
}

function readNumberFormats(xml: string, indices: ReadonlySet<number>) {
  const formats = new Map<number, string>()
  const formatIds = new Map<number, number>()
  let styleIndex = -1
  scanXml(xml, {
    open(tag, path) {
      if (path.length !== 3 || !isSpreadsheetTag(path[0], 'styleSheet')) return
      const { numFmtId, formatCode } = tag.attributes
      if (isSpreadsheetTag(path[1], 'numFmts') && isSpreadsheetTag(tag, 'numFmt') && numFmtId && formatCode) {
        formats.set(Number(numFmtId.value), formatCode.value)
      }
      if (isSpreadsheetTag(path[1], 'cellXfs') && isSpreadsheetTag(tag, 'xf')) {
        styleIndex += 1
        if (indices.has(styleIndex) && numFmtId) formatIds.set(styleIndex, Number(numFmtId.value))
      }
    },
  })

  return { formats, formatIds }
}

export async function readWorksheetCorrections(bytes: ArrayBuffer, worksheetId: number): Promise<WorksheetCorrections> {
  const zip = await JSZip.loadAsync(bytes)
  const { sheetName, worksheet, sharedStrings, styles } = await locateSheetParts(zip, worksheetId)
  const { sources, numericStyles, shiftedColumns } = readRowCells(await readPart(zip, worksheet))
  const sharedIndices = new Set<number>()
  for (const value of sources.values()) {
    if (typeof value === 'object' && 'sharedString' in value) sharedIndices.add(value.sharedString)
  }
  const [shared, stylesData] = await Promise.all([
    sharedIndices.size ? readPart(zip, sharedStrings).then(xml => readSharedText(xml, sharedIndices)) : undefined,
    numericStyles.size && styles
      ? readPart(zip, styles).then(xml => readNumberFormats(xml, new Set(numericStyles.values())))
      : undefined,
  ])

  // Leave unsupported rich text and other ExcelJS types to the template validator.
  const cells = new Map<string, CellCorrection>()
  for (const [address, source] of sources) {
    const value = typeof source === 'object' && 'sharedString' in source
      ? shared?.get(source.sharedString)
      : source
    if (value !== undefined) cells.set(address, value)
  }

  // ExcelJS strips some escapes in custom formats. Their original spelling matters to padding checks.
  const numberFormats = new Map<string, string>()
  const builtInDateCells = new Set<string>()
  if (stylesData) {
    for (const [address, index] of numericStyles) {
      const formatId = stylesData.formatIds.get(index)
      if (formatId === undefined) continue
      const format = stylesData.formats.get(formatId)
      if (format !== undefined) numberFormats.set(address, format)
      else if (localizedDateFormatIds.has(formatId)) builtInDateCells.add(address)
    }
  }
  return { sheetName, cells, numberFormats, builtInDateCells, shiftedColumns }
}
