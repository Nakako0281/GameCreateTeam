import { inlineToPlainText } from './parser'
import type {
  BlockNode,
  ExtractedTable,
  FormatterOptions,
  InlineNode,
} from './types'

export function isFormulaInjectionRisk(cell: string): boolean {
  const trimmed = cell.trim()
  if (!trimmed) return false
  const first = trimmed[0]
  if (
    first === '=' ||
    first === '+' ||
    first === '@' ||
    first === '\t' ||
    first === '\r'
  ) {
    return true
  }
  if (first === '-') {
    // 通常の負数（例: -120, -3.5%, -1,200）は安全扱い
    return !/^-\d[\d,.]*%?$/.test(trimmed)
  }
  return false
}

export function isLeadingZeroNumeric(cell: string): boolean {
  return /^0\d+$/.test(cell.trim())
}

function escapeDelimitedCell(value: string, delimiter: '\t' | ','): string {
  const needsQuotes =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  if (!needsQuotes) return value
  return `"${value.replace(/"/g, '""')}"`
}

function serializeDelimitedTable(
  headers: string[],
  rows: string[][],
  delimiter: '\t' | ',',
  lineEnding: '\n' | '\r\n'
): string {
  const allRows = [headers, ...rows]
  return allRows
    .map((row) =>
      row.map((cell) => escapeDelimitedCell(cell, delimiter)).join(delimiter)
    )
    .join(lineEnding)
}

export function createExcelCsvBlobBytes(csvText: string): Uint8Array {
  const bom = new Uint8Array([0xef, 0xbb, 0xbf])
  const encoded = new TextEncoder().encode(csvText)
  const out = new Uint8Array(bom.length + encoded.length)
  out.set(bom, 0)
  out.set(encoded, bom.length)
  return out
}

export function extractTables(
  blocks: BlockNode[],
  options: FormatterOptions
): ExtractedTable[] {
  const tables: ExtractedTable[] = []
  let lastHeading = ''

  const walk = (list: BlockNode[]) => {
    for (const block of list) {
      if (block.type === 'heading') {
        lastHeading = inlineToPlainText(block.children, false).trim()
      } else if (block.type === 'blockquote') {
        walk(block.blocks)
      } else if (block.type === 'table') {
        const index = tables.length + 1
        let formulaDangerCount = 0
        let leadingZeroCount = 0

        const transformCell = (nodes: InlineNode[]): string => {
          const raw = inlineToPlainText(nodes, false).trim()
          if (isLeadingZeroNumeric(raw)) {
            leadingZeroCount++
          }
          if (isFormulaInjectionRisk(raw)) {
            formulaDangerCount++
            return options.guardFormulaInjection ? `'${raw}` : raw
          }
          return raw
        }

        const headers = block.headers.map(transformCell)
        const rows = block.rows.map((row) => row.map(transformCell))
        const tsv = serializeDelimitedTable(headers, rows, '\t', '\n')
        const csv = serializeDelimitedTable(headers, rows, ',', '\r\n')

        tables.push({
          index,
          title: lastHeading || `表 ${index}`,
          headers,
          rows,
          tsv,
          csv,
          formulaDangerCount,
          leadingZeroCount,
        })
      }
    }
  }

  walk(blocks)
  return tables
}
