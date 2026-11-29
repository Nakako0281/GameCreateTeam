import { inlineToPlainText } from './parser'
import { formatMonospaceTable } from './slack'
import type {
  BlockNode,
  ExtractedTable,
  FormatStats,
  FormatterOptions,
  ListItemNode,
  ParseStats,
} from './types'

export function listItemsToPlain(items: ListItemNode[], depth = 0): string[] {
  const lines: string[] = []
  const indent = '  '.repeat(depth)
  let orderCounter = 1
  for (const item of items) {
    const bullet = item.ordered ? `${item.number ?? orderCounter}. ` : '・'
    orderCounter++
    const taskPrefix =
      item.task === 'checked'
        ? '[済] '
        : item.task === 'unchecked'
          ? '[未] '
          : ''
    lines.push(
      `${indent}${bullet}${taskPrefix}${inlineToPlainText(item.content, true)}`
    )
    if (item.children.length > 0) {
      lines.push(...listItemsToPlain(item.children, depth + 1))
    }
  }
  return lines
}

export function blocksToPlainText(
  blocks: BlockNode[],
  options: FormatterOptions
): string {
  const chunks: string[] = []
  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const text = inlineToPlainText(block.children, false).trim()
        if (block.level === 1) {
          chunks.push(`■ ${text}`)
        } else if (block.level === 2) {
          chunks.push(`【${text}】`)
        } else {
          chunks.push(`▼ ${text}`)
        }
        break
      }
      case 'paragraph':
        chunks.push(inlineToPlainText(block.children, true))
        break
      case 'codeblock': {
        const header = block.lang ? `[コード: ${block.lang}]` : '[コード]'
        chunks.push(`${header}\n${block.code}`)
        break
      }
      case 'blockquote': {
        const inner = blocksToPlainText(block.blocks, options)
        chunks.push(
          inner
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n')
        )
        break
      }
      case 'list':
        chunks.push(listItemsToPlain(block.items).join('\n'))
        break
      case 'hr':
        chunks.push('----------------------------------------')
        break
      case 'table': {
        const hTexts = block.headers.map((h) =>
          inlineToPlainText(h, false).trim()
        )
        const rTexts = block.rows.map((r) =>
          r.map((c) => inlineToPlainText(c, true).trim())
        )
        chunks.push(formatMonospaceTable(hTexts, rTexts))
        break
      }
    }
  }
  const joined = chunks.join('\n\n')
  return options.collapseBlankLines
    ? joined.replace(/\n{3,}/g, '\n\n').trim()
    : joined.trim()
}

export function countListItems(items: ListItemNode[]): number {
  let count = 0
  for (const item of items) {
    count++
    if (item.children.length > 0) {
      count += countListItems(item.children)
    }
  }
  return count
}

export function collectBlockStats(
  blocks: BlockNode[],
  tables: ExtractedTable[],
  parseStats: ParseStats
): FormatStats {
  let headingCount = 0
  let codeBlockCount = 0
  let listItemCount = 0

  const walk = (list: BlockNode[]) => {
    for (const block of list) {
      if (block.type === 'heading') headingCount++
      else if (block.type === 'codeblock') codeBlockCount++
      else if (block.type === 'list') listItemCount += countListItems(block.items)
      else if (block.type === 'blockquote') walk(block.blocks)
    }
  }

  walk(blocks)

  const formulaDangerCount = tables.reduce(
    (sum, t) => sum + t.formulaDangerCount,
    0
  )

  return {
    headingCount,
    tableCount: tables.length,
    codeBlockCount,
    listItemCount,
    formulaDangerCount,
    blockedUnsafeLinks: parseStats.blockedUnsafeLinks,
    blockedExternalImages: parseStats.blockedExternalImages,
  }
}
