import { inlineToPlainText } from './parser'
import type {
  BlockNode,
  FormatterOptions,
  InlineNode,
  ListItemNode,
} from './types'

export function getDisplayWidth(str: string): number {
  let width = 0
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0
    const isWide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff01 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6)
    width += isWide ? 2 : 1
  }
  return width
}

export function padDisplayRight(str: string, targetWidth: number): string {
  const diff = Math.max(0, targetWidth - getDisplayWidth(str))
  return str + ' '.repeat(diff)
}

export function formatMonospaceTable(
  headers: string[],
  rows: string[][]
): string {
  const cleanCell = (s: string) => s.replace(/\r?\n+/g, ' ').trim()
  const hCells = headers.map(cleanCell)
  const rCells = rows.map((row) => row.map(cleanCell))
  const colWidths = hCells.map((h, idx) => {
    let maxW = getDisplayWidth(h)
    for (const r of rCells) {
      maxW = Math.max(maxW, getDisplayWidth(r[idx] || ''))
    }
    return Math.max(2, maxW)
  })

  const formatRow = (cells: string[]) =>
    cells.map((c, idx) => padDisplayRight(c || '', colWidths[idx])).join(' | ')
  const separator = colWidths.map((w) => '-'.repeat(w)).join('-+-')

  return [
    formatRow(hCells),
    separator,
    ...rCells.map((r) => formatRow(r)),
  ].join('\n')
}

export function inlineToSlack(nodes: InlineNode[]): string {
  let out = ''
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        out += node.text
        break
      case 'strong':
        out += `*${inlineToSlack(node.children)}*`
        break
      case 'em':
        out += `_${inlineToSlack(node.children)}_`
        break
      case 'strike':
        out += `~${inlineToSlack(node.children)}~`
        break
      case 'code':
        out += `\`${node.code}\``
        break
      case 'link': {
        const label = inlineToPlainText(node.label, false)
        if (!node.safe || !node.url) {
          out += label
        } else if (label === node.url) {
          out += `<${node.url}>`
        } else {
          out += `<${node.url}|${label}>`
        }
        break
      }
      case 'image':
        out += node.alt ? `[画像: ${node.alt}]` : '[画像]'
        break
      case 'br':
        out += '\n'
        break
    }
  }
  return out
}

export function listItemsToSlack(items: ListItemNode[], depth = 0): string[] {
  const lines: string[] = []
  const indent = '  '.repeat(depth)
  let orderCounter = 1
  for (const item of items) {
    const bullet = item.ordered
      ? `${item.number ?? orderCounter}. `
      : '• '
    orderCounter++
    const taskPrefix =
      item.task === 'checked'
        ? '[x] '
        : item.task === 'unchecked'
          ? '[ ] '
          : ''
    lines.push(`${indent}${bullet}${taskPrefix}${inlineToSlack(item.content)}`)
    if (item.children.length > 0) {
      lines.push(...listItemsToSlack(item.children, depth + 1))
    }
  }
  return lines
}

export function blocksToSlack(
  blocks: BlockNode[],
  options: FormatterOptions
): string {
  const chunks: string[] = []
  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const plainTitle = inlineToPlainText(block.children, false).trim()
        chunks.push(`*${plainTitle}*`)
        break
      }
      case 'paragraph':
        chunks.push(inlineToSlack(block.children))
        break
      case 'codeblock':
        chunks.push(`\`\`\`\n${block.code}\n\`\`\``)
        break
      case 'blockquote': {
        const inner = blocksToSlack(block.blocks, options)
        chunks.push(
          inner
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n')
        )
        break
      }
      case 'list':
        chunks.push(listItemsToSlack(block.items).join('\n'))
        break
      case 'hr':
        chunks.push('---')
        break
      case 'table': {
        const hTexts = block.headers.map((h) =>
          inlineToPlainText(h, false).trim()
        )
        const rTexts = block.rows.map((r) =>
          r.map((c) => inlineToPlainText(c, false).trim())
        )
        if (options.slackTableStyle === 'bullets') {
          const bulletRows = rTexts.map((row) => {
            const pairs = hTexts
              .map((h, idx) => `*${h}*: ${row[idx] || ''}`)
              .join(' / ')
            return `• ${pairs}`
          })
          chunks.push(bulletRows.join('\n'))
        } else {
          chunks.push(
            `\`\`\`\n${formatMonospaceTable(hTexts, rTexts)}\n\`\`\``
          )
        }
        break
      }
    }
  }
  const joined = chunks.join('\n\n')
  return options.collapseBlankLines
    ? joined.replace(/\n{3,}/g, '\n\n').trim()
    : joined.trim()
}
