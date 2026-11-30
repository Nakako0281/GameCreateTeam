import type { BlockNode, InlineNode, ListItemNode } from './types'

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function inlineToHtml(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return escapeHtml(node.text)
        case 'strong':
          return `<strong>${inlineToHtml(node.children)}</strong>`
        case 'em':
          return `<em>${inlineToHtml(node.children)}</em>`
        case 'strike':
          return `<s>${inlineToHtml(node.children)}</s>`
        case 'code':
          return `<code style="background-color:#f1f5f9;padding:1px 4px;border-radius:4px;font-family:monospace;font-size:0.9em;">${escapeHtml(node.code)}</code>`
        case 'link': {
          const inner = inlineToHtml(node.label)
          if (!node.safe || !node.url) {
            return inner
          }
          return `<a href="${escapeHtml(node.url)}" style="color:#0369a1;text-decoration:underline;">${inner}</a>`
        }
        case 'image': {
          const label = node.alt ? `[画像: ${node.alt}]` : '[画像]'
          return `<span style="color:#475569;font-size:0.9em;">${escapeHtml(label)}</span>`
        }
        case 'br':
          return '<br />'
      }
    })
    .join('')
}

function listItemsToHtml(items: ListItemNode[], ordered: boolean): string {
  const tag = ordered ? 'ol' : 'ul'
  const inner = items
    .map((item) => {
      const taskPrefix =
        item.task === 'checked'
          ? '[x] '
          : item.task === 'unchecked'
            ? '[ ] '
            : ''
      const childrenHtml =
        item.children.length > 0
          ? listItemsToHtml(
              item.children,
              Boolean(item.children[0]?.ordered)
            )
          : ''
      return `<li>${taskPrefix}${inlineToHtml(item.content)}${childrenHtml}</li>`
    })
    .join('')
  return `<${tag} style="margin:0 0 10px 0;padding-left:22px;">${inner}</${tag}>`
}

export function blocksToRichHtml(blocks: BlockNode[]): string {
  const headingSizes: Record<number, string> = {
    1: '1.5em',
    2: '1.25em',
    3: '1.1em',
    4: '1em',
    5: '0.95em',
    6: '0.9em',
  }

  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading': {
          const tag = `h${block.level}`
          const size = headingSizes[block.level] || '1em'
          return `<${tag} style="font-size:${size};font-weight:700;margin:14px 0 6px 0;color:#0f172a;">${inlineToHtml(block.children)}</${tag}>`
        }
        case 'paragraph':
          return `<p style="margin:0 0 10px 0;line-height:1.65;">${inlineToHtml(block.children)}</p>`
        case 'codeblock':
          return `<pre style="background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;padding:10px 12px;margin:0 0 12px 0;font-family:monospace;font-size:0.875em;white-space:pre-wrap;"><code>${escapeHtml(block.code)}</code></pre>`
        case 'blockquote':
          return `<blockquote style="border-left:3px solid #94a3b8;padding-left:12px;margin:0 0 10px 0;color:#475569;">${blocksToRichHtml(block.blocks)}</blockquote>`
        case 'list':
          return listItemsToHtml(block.items, block.ordered)
        case 'hr':
          return '<hr style="border:none;border-top:1px solid #cbd5e1;margin:14px 0;" />'
        case 'table': {
          const ths = block.headers
            .map((cell, idx) => {
              const align = block.alignments[idx] || 'left'
              return `<th style="border:1px solid #cbd5e1;background-color:#f1f5f9;padding:6px 10px;text-align:${align};font-weight:700;">${inlineToHtml(cell)}</th>`
            })
            .join('')
          const trs = block.rows
            .map((row) => {
              const tds = row
                .map((cell, idx) => {
                  const align = block.alignments[idx] || 'left'
                  return `<td style="border:1px solid #cbd5e1;padding:6px 10px;text-align:${align};vertical-align:top;">${inlineToHtml(cell)}</td>`
                })
                .join('')
              return `<tr>${tds}</tr>`
            })
            .join('')
          return `<table style="border-collapse:collapse;width:100%;margin:0 0 12px 0;font-size:0.95em;"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`
        }
      }
    })
    .join('\n')
}
