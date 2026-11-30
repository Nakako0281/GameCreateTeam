import type {
  BlockNode,
  FormatterOptions,
  InlineNode,
  ListItemNode,
  ParseStats,
  TableAlign,
} from './types'

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'yclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
])

const LATEX_SYMBOL_MAP: Record<string, string> = {
  '\\times': '×',
  '\\cdot': '・',
  '\\div': '÷',
  '\\pm': '±',
  '\\mp': '∓',
  '\\approx': '≈',
  '\\neq': '≠',
  '\\ne': '≠',
  '\\leq': '≤',
  '\\le': '≤',
  '\\geq': '≥',
  '\\ge': '≥',
  '\\to': '→',
  '\\rightarrow': '→',
  '\\leftarrow': '←',
  '\\iff': '⇔',
  '\\Rightarrow': '⇒',
  '\\infty': '∞',
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\Delta': 'Δ',
  '\\epsilon': 'ε',
  '\\theta': 'θ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\pi': 'π',
  '\\sigma': 'σ',
  '\\Sigma': 'Σ',
  '\\sum': '∑',
  '\\prod': '∏',
  '\\phi': 'φ',
  '\\omega': 'ω',
  '\\Omega': 'Ω',
  '\\%': '%',
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  n: 'ⁿ',
}

function normalizeNewlines(input: string): string {
  return input.replace(/\r\n?/g, '\n')
}

export function isSafeUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (!trimmed) return false
  // 制御文字・空白がスキーム前に紛れる攻撃を拒否
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false
  return /^(?:https?:\/\/|mailto:)/i.test(trimmed)
}

export function cleanUrl(rawUrl: string, stripTracking: boolean): string {
  const trimmed = rawUrl.trim()
  if (!stripTracking || !/^https?:\/\//i.test(trimmed)) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    let modified = false
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key)
        modified = true
      }
    }
    return modified ? parsed.toString() : trimmed
  } catch {
    return trimmed
  }
}

function readBracedArg(
  input: string,
  startIdx: number
): { value: string; nextIdx: number } | null {
  let idx = startIdx
  while (idx < input.length && input[idx] === ' ') idx++
  if (idx >= input.length || input[idx] !== '{') return null
  let depth = 0
  let out = ''
  for (let i = idx; i < input.length; i++) {
    const ch = input[i]
    if (ch === '{') {
      if (depth > 0) out += ch
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        return { value: out, nextIdx: i + 1 }
      }
      out += ch
    } else {
      out += ch
    }
  }
  return null
}

function replaceLatexCommandWithTwoArgs(
  text: string,
  cmd: string,
  formatter: (a: string, b: string) => string
): string {
  let result = text
  let searchFrom = 0
  while (true) {
    const idx = result.indexOf(cmd, searchFrom)
    if (idx < 0) break
    const afterCmd = idx + cmd.length
    if (afterCmd < result.length && /[A-Za-z]/.test(result[afterCmd])) {
      searchFrom = afterCmd
      continue
    }
    const arg1 = readBracedArg(result, afterCmd)
    if (!arg1) {
      searchFrom = afterCmd
      continue
    }
    const arg2 = readBracedArg(result, arg1.nextIdx)
    if (!arg2) {
      searchFrom = afterCmd
      continue
    }
    const formatted = formatter(arg1.value, arg2.value)
    result = result.slice(0, idx) + formatted + result.slice(arg2.nextIdx)
    searchFrom = idx + formatted.length
  }
  return result
}

function replaceLatexCommandWithOneArg(
  text: string,
  cmd: string,
  formatter: (a: string) => string
): string {
  let result = text
  let searchFrom = 0
  while (true) {
    const idx = result.indexOf(cmd, searchFrom)
    if (idx < 0) break
    const afterCmd = idx + cmd.length
    if (afterCmd < result.length && /[A-Za-z]/.test(result[afterCmd])) {
      searchFrom = afterCmd
      continue
    }
    const arg1 = readBracedArg(result, afterCmd)
    if (!arg1) {
      searchFrom = afterCmd
      continue
    }
    const formatted = formatter(arg1.value)
    result = result.slice(0, idx) + formatted + result.slice(arg1.nextIdx)
    searchFrom = idx + formatted.length
  }
  return result
}

export function normalizeLatexExpression(expr: string): string {
  let out = expr.trim()
  if (!out) return ''

  // ネストされた \frac や \sqrt のため最大3パス展開
  for (let pass = 0; pass < 3; pass++) {
    const prev = out
    out = replaceLatexCommandWithTwoArgs(out, '\\frac', (a, b) => {
      const lhs = /[+\-*/\s]/.test(a.trim()) ? `(${a.trim()})` : a.trim()
      const rhs = /[+\-*/\s]/.test(b.trim()) ? `(${b.trim()})` : b.trim()
      return `${lhs}/${rhs}`
    })
    out = replaceLatexCommandWithTwoArgs(out, '\\dfrac', (a, b) => {
      const lhs = /[+\-*/\s]/.test(a.trim()) ? `(${a.trim()})` : a.trim()
      const rhs = /[+\-*/\s]/.test(b.trim()) ? `(${b.trim()})` : b.trim()
      return `${lhs}/${rhs}`
    })
    out = replaceLatexCommandWithOneArg(
      out,
      '\\sqrt',
      (a) => `√(${a.trim()})`
    )
    for (const textCmd of ['\\text', '\\mathrm', '\\mathbf', '\\operatorname']) {
      out = replaceLatexCommandWithOneArg(out, textCmd, (a) => a)
    }
    if (out === prev) break
  }

  for (const [cmd, sym] of Object.entries(LATEX_SYMBOL_MAP)) {
    out = out.split(cmd).join(sym)
  }

  out = out.replace(/\^\{([0-9+\-n]+)\}/g, (_, chars: string) =>
    chars
      .split('')
      .map((c) => SUPERSCRIPT_MAP[c] || c)
      .join('')
  )
  out = out.replace(
    /\^([0-9n])/g,
    (_, ch: string) => SUPERSCRIPT_MAP[ch] || `^${ch}`
  )
  out = out.replace(/_\{([^}]+)\}/g, '_$1')
  out = out.replace(/\\[,;:! ]/g, ' ')
  out = out.replace(/\s+/g, ' ').trim()
  return out
}

function isLikelyMathExpression(expr: string): boolean {
  const trimmed = expr.trim()
  if (!trimmed) return false
  if (trimmed.length > 240) return false
  if (/[\\^_={}<>]/.test(trimmed)) return true
  if (
    /[A-Za-z]\s*[+\-*/]/.test(trimmed) ||
    /[+\-*/]\s*[A-Za-z]/.test(trimmed)
  ) {
    return true
  }
  if (/\d\s*[+\-*/=]\s*\d/.test(trimmed)) return true
  if (/^[A-Za-z](?:_[A-Za-z0-9]+|\([A-Za-z0-9,\s]+\))?$/.test(trimmed)) {
    return true
  }
  return false
}

function findNextUnescapedToken(
  input: string,
  token: string,
  fromIdx: number
): number {
  let i = fromIdx
  while (i <= input.length - token.length) {
    if (input[i] === '\\') {
      i += 2
      continue
    }
    if (input.startsWith(token, i)) {
      return i
    }
    i++
  }
  return -1
}

function parseLinkOrImage(
  input: string,
  bracketIdx: number
): { label: string; url: string; nextIdx: number } | null {
  let depth = 0
  let closeBracket = -1
  let i = bracketIdx
  while (i < input.length) {
    const ch = input[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '`') {
      const nextTick = input.indexOf('`', i + 1)
      if (nextTick >= 0) {
        i = nextTick + 1
        continue
      }
    }
    if (ch === '[') {
      depth++
    } else if (ch === ']') {
      depth--
      if (depth === 0) {
        closeBracket = i
        break
      }
    }
    i++
  }

  if (closeBracket < 0 || input[closeBracket + 1] !== '(') return null

  let pDepth = 1
  let j = closeBracket + 2
  let closeParen = -1
  while (j < input.length) {
    const ch = input[j]
    if (ch === '\\') {
      j += 2
      continue
    }
    if (ch === '(') {
      pDepth++
    } else if (ch === ')') {
      pDepth--
      if (pDepth === 0) {
        closeParen = j
        break
      }
    } else if (ch === '\n') {
      return null
    }
    j++
  }

  if (closeParen < 0) return null

  const label = input.slice(bracketIdx + 1, closeBracket)
  let rawDest = input.slice(closeBracket + 2, closeParen).trim()

  // Optional title: (https://example.com "title")
  const titleMatch = rawDest.match(/^(\S+)\s+(?:"[^"]*"|'[^']*')$/)
  if (titleMatch) {
    rawDest = titleMatch[1]
  }
  if (rawDest.startsWith('<') && rawDest.endsWith('>')) {
    rawDest = rawDest.slice(1, -1).trim()
  }

  return { label, url: rawDest, nextIdx: closeParen + 1 }
}

function matchCitationToken(input: string, idx: number): number {
  if (input[idx] === '[') {
    let j = idx + 1
    let hasDigit = false
    while (j < input.length) {
      const ch = input[j]
      if (ch >= '0' && ch <= '9') {
        hasDigit = true
        j++
      } else if (ch === ',' || ch === ' ' || ch === '、') {
        j++
      } else {
        break
      }
    }
    if (hasDigit && input[j] === ']' && input[j + 1] !== '(') {
      return j + 1
    }
  } else if (input[idx] === '【') {
    let j = idx + 1
    let hasDigit = false
    while (j < input.length) {
      const ch = input[j]
      if (ch >= '0' && ch <= '9') {
        hasDigit = true
        j++
      } else if (ch === ',' || ch === ' ' || ch === '、') {
        j++
      } else {
        break
      }
    }
    if (hasDigit && input[j] === '】') {
      return j + 1
    }
  }
  return -1
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true
  return !/[A-Za-z0-9]/.test(ch)
}

function pushTextNode(nodes: InlineNode[], text: string): void {
  if (!text) return
  const prev = nodes[nodes.length - 1]
  if (prev && prev.type === 'text') {
    prev.text += text
  } else {
    nodes.push({ type: 'text', text })
  }
}

export function parseInline(
  input: string,
  options: FormatterOptions,
  stats: ParseStats
): InlineNode[] {
  const nodes: InlineNode[] = []
  let i = 0

  while (i < input.length) {
    const ch = input[i]

    // 1. LaTeX delimiters \(...\) and \[...\]
    if (options.normalizeMath && ch === '\\') {
      if (input[i + 1] === '(') {
        const endIdx = input.indexOf('\\)', i + 2)
        if (endIdx >= 0) {
          pushTextNode(
            nodes,
            normalizeLatexExpression(input.slice(i + 2, endIdx))
          )
          i = endIdx + 2
          continue
        }
      }
      if (input[i + 1] === '[') {
        const endIdx = input.indexOf('\\]', i + 2)
        if (endIdx >= 0) {
          pushTextNode(
            nodes,
            normalizeLatexExpression(input.slice(i + 2, endIdx))
          )
          i = endIdx + 2
          continue
        }
      }
    }

    // 2. Backslash escape
    if (ch === '\\' && i + 1 < input.length) {
      const next = input[i + 1]
      if (/^[\\`*_{}[\]()#+\-.!|~<>]$/.test(next)) {
        pushTextNode(nodes, next)
        i += 2
        continue
      }
    }

    // 3. Inline code `...`
    if (ch === '`') {
      let tickCount = 1
      while (input[i + tickCount] === '`') tickCount++
      const fence = '`'.repeat(tickCount)
      const closeIdx = input.indexOf(fence, i + tickCount)
      if (closeIdx >= 0) {
        // Ensure exact fence match
        const codeContent = input.slice(i + tickCount, closeIdx).trim()
        nodes.push({ type: 'code', code: codeContent })
        i = closeIdx + tickCount
        continue
      }
    }

    // 4. Inline <br> tag
    if (ch === '<') {
      const brMatch = input.slice(i).match(/^<br\s*\/?>/i)
      if (brMatch) {
        nodes.push({ type: 'br' })
        i += brMatch[0].length
        continue
      }
    }

    // 5. LaTeX $$...$$ or $...$
    if (options.normalizeMath && ch === '$') {
      if (input[i + 1] === '$') {
        const closeIdx = findNextUnescapedToken(input, '$$', i + 2)
        if (closeIdx >= 0) {
          pushTextNode(
            nodes,
            normalizeLatexExpression(input.slice(i + 2, closeIdx))
          )
          i = closeIdx + 2
          continue
        }
      } else if (input[i + 1] && !/\s/.test(input[i + 1])) {
        const closeIdx = findNextUnescapedToken(input, '$', i + 1)
        if (
          closeIdx > i + 1 &&
          input[closeIdx + 1] !== '$' &&
          !/\s/.test(input[closeIdx - 1]) &&
          !/[0-9A-Za-z]/.test(input[closeIdx + 1] || '')
        ) {
          const expr = input.slice(i + 1, closeIdx)
          if (!expr.includes('\n') && isLikelyMathExpression(expr)) {
            pushTextNode(nodes, normalizeLatexExpression(expr))
            i = closeIdx + 1
            continue
          }
        }
      }
    }

    // 6. Image ![alt](url) -> zero-transmission: never emit <img>
    if (ch === '!' && input[i + 1] === '[') {
      const parsedImg = parseLinkOrImage(input, i + 1)
      if (parsedImg) {
        stats.blockedExternalImages++
        nodes.push({
          type: 'image',
          alt: parsedImg.label.trim(),
          url: cleanUrl(parsedImg.url, options.stripAiCitations),
        })
        i = parsedImg.nextIdx
        continue
      }
    }

    // 7. AI citation badge [1], [1][2], 【1】
    if (options.stripAiCitations && (ch === '[' || ch === '【')) {
      const citEnd = matchCitationToken(input, i)
      if (citEnd > 0) {
        i = citEnd
        continue
      }
    }

    // 8. Link [label](url)
    if (ch === '[') {
      const parsedLink = parseLinkOrImage(input, i)
      if (parsedLink) {
        const safe = isSafeUrl(parsedLink.url)
        if (!safe) {
          stats.blockedUnsafeLinks++
        }
        const finalUrl = safe
          ? cleanUrl(parsedLink.url, options.stripAiCitations)
          : ''
        nodes.push({
          type: 'link',
          label: parseInline(parsedLink.label, options, stats),
          url: finalUrl,
          safe,
        })
        i = parsedLink.nextIdx
        continue
      }
    }

    // 9. Strikethrough ~~...~~
    if (ch === '~' && input[i + 1] === '~') {
      const closeIdx = findNextUnescapedToken(input, '~~', i + 2)
      if (closeIdx > i + 2) {
        nodes.push({
          type: 'strike',
          children: parseInline(input.slice(i + 2, closeIdx), options, stats),
        })
        i = closeIdx + 2
        continue
      }
    }

    // 10. Strong **...** or __...__
    if (
      (ch === '*' && input[i + 1] === '*') ||
      (ch === '_' && input[i + 1] === '_' && isWordBoundaryChar(input[i - 1]))
    ) {
      const marker = ch + ch
      const closeIdx = findNextUnescapedToken(input, marker, i + 2)
      if (
        closeIdx > i + 2 &&
        (ch === '*' || isWordBoundaryChar(input[closeIdx + 2]))
      ) {
        nodes.push({
          type: 'strong',
          children: parseInline(input.slice(i + 2, closeIdx), options, stats),
        })
        i = closeIdx + 2
        continue
      }
    }

    // 11. Emphasis *...* or _..._
    if (
      (ch === '*' && input[i + 1] !== '*' && !/\s/.test(input[i + 1] || '')) ||
      (ch === '_' &&
        input[i + 1] !== '_' &&
        isWordBoundaryChar(input[i - 1]) &&
        !/\s/.test(input[i + 1] || ''))
    ) {
      const marker = ch
      let searchIdx = i + 1
      let closeIdx = -1
      while (searchIdx < input.length) {
        const candidate = findNextUnescapedToken(input, marker, searchIdx)
        if (candidate < 0) break
        if (input[candidate + 1] === marker) {
          searchIdx = candidate + 2
          continue
        }
        if (
          !/\s/.test(input[candidate - 1] || '') &&
          (marker === '*' || isWordBoundaryChar(input[candidate + 1]))
        ) {
          closeIdx = candidate
          break
        }
        searchIdx = candidate + 1
      }
      if (closeIdx > i + 1) {
        nodes.push({
          type: 'em',
          children: parseInline(input.slice(i + 1, closeIdx), options, stats),
        })
        i = closeIdx + 1
        continue
      }
    }

    // 12. Bare URL https://... or http://...
    if (
      (input.startsWith('https://', i) || input.startsWith('http://', i)) &&
      isWordBoundaryChar(input[i - 1])
    ) {
      let end = i
      while (
        end < input.length &&
        !/[\s<>"'`\])）」】、。]/.test(input[end])
      ) {
        end++
      }
      const rawUrl = input.slice(i, end)
      if (rawUrl.length > 8 && isSafeUrl(rawUrl)) {
        const cleaned = cleanUrl(rawUrl, options.stripAiCitations)
        nodes.push({
          type: 'link',
          label: [{ type: 'text', text: cleaned }],
          url: cleaned,
          safe: true,
        })
        i = end
        continue
      }
    }

    pushTextNode(nodes, ch)
    i++
  }

  return nodes
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim()
  let inner = trimmed
  if (inner.startsWith('|')) inner = inner.slice(1)
  if (inner.endsWith('|') && !inner.endsWith('\\|')) {
    inner = inner.slice(0, -1)
  }

  const cells: string[] = []
  let current = ''
  let inCode = false
  let i = 0

  while (i < inner.length) {
    const ch = inner[i]
    if (ch === '\\' && inner[i + 1] === '|') {
      current += '|'
      i += 2
      continue
    }
    if (ch === '`') {
      inCode = !inCode
      current += ch
      i++
      continue
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim())
      current = ''
      i++
      continue
    }
    current += ch
    i++
  }
  cells.push(current.trim())
  return cells
}

function parseTableAlignments(line: string): TableAlign[] | null {
  if (!line.includes('|')) return null
  const cells = splitTableRow(line)
  if (cells.length === 0) return null
  const alignments: TableAlign[] = []
  for (const cell of cells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    if (left && right) alignments.push('center')
    else if (right) alignments.push('right')
    else if (left) alignments.push('left')
    else alignments.push(null)
  }
  return alignments
}

function isHorizontalRuleLine(line: string): boolean {
  const trimmed = line.trim()
  if (trimmed.length < 3) return false
  return /^(?:-{3,}|\*{3,}|_{3,}|(?:-\s+){2,}-|(?:\*\s+){2,}\*|(?:_\s+){2,}_)$/.test(
    trimmed
  )
}

function parseHeadingLine(
  line: string
): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/)
  if (!match) return null
  return {
    level: match[1].length as 1 | 2 | 3 | 4 | 5 | 6,
    text: match[2].trim(),
  }
}

interface ParsedListLine {
  indent: number
  ordered: boolean
  number?: number
  task?: 'checked' | 'unchecked'
  content: string
}

function parseListLine(line: string): ParsedListLine | null {
  const ulMatch = line.match(/^(\s*)([-*+])\s+(.*)$/)
  if (ulMatch) {
    let content = ulMatch[3]
    let task: 'checked' | 'unchecked' | undefined
    const taskMatch = content.match(/^\[(x|X| )\]\s+(.*)$/)
    if (taskMatch) {
      task = taskMatch[1].toLowerCase() === 'x' ? 'checked' : 'unchecked'
      content = taskMatch[2]
    }
    return {
      indent: ulMatch[1].replace(/\t/g, '  ').length,
      ordered: false,
      task,
      content,
    }
  }

  const olMatch = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/)
  if (olMatch) {
    let content = olMatch[3]
    let task: 'checked' | 'unchecked' | undefined
    const taskMatch = content.match(/^\[(x|X| )\]\s+(.*)$/)
    if (taskMatch) {
      task = taskMatch[1].toLowerCase() === 'x' ? 'checked' : 'unchecked'
      content = taskMatch[2]
    }
    return {
      indent: olMatch[1].replace(/\t/g, '  ').length,
      ordered: true,
      number: Number(olMatch[2]),
      task,
      content,
    }
  }

  return null
}

function isBlockStartLine(lines: string[], idx: number): boolean {
  const line = lines[idx]
  if (!line.trim()) return true
  if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) return true
  if (parseHeadingLine(line)) return true
  if (/^\s{0,3}>/.test(line)) return true
  if (parseListLine(line)) return true
  if (isHorizontalRuleLine(line)) return true
  if (
    line.includes('|') &&
    idx + 1 < lines.length &&
    parseTableAlignments(lines[idx + 1]) !== null
  ) {
    return true
  }
  return false
}

function appendParagraphLines(
  lines: string[],
  options: FormatterOptions,
  stats: ParseStats
): InlineNode[] {
  let joined = ''
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx]
    const hardBreak = /\s{2,}$/.test(raw)
    const trimmed = raw.trim()
    if (idx === 0) {
      joined += trimmed
    } else if (hardBreak) {
      joined += '<br>' + trimmed
    } else {
      const prevChar = joined[joined.length - 1] || ''
      const nextChar = trimmed[0] || ''
      const needsSpace =
        /[A-Za-z0-9.,!?;:)\]]/.test(prevChar) &&
        /[A-Za-z0-9([\[]/.test(nextChar)
      joined += (needsSpace ? ' ' : '') + trimmed
    }
  }
  return parseInline(joined, options, stats)
}

function parseListBlock(
  lines: string[],
  startIdx: number,
  options: FormatterOptions,
  stats: ParseStats
): { block: BlockNode; nextIdx: number } {
  const rootItems: ListItemNode[] = []
  const stack: Array<{ indent: number; items: ListItemNode[] }> = [
    { indent: -1, items: rootItems },
  ]
  const firstParsed = parseListLine(lines[startIdx])!
  const rootOrdered = firstParsed.ordered
  let i = startIdx

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      // Check if next non-empty line continues list
      let lookAhead = i + 1
      while (lookAhead < lines.length && !lines[lookAhead].trim()) {
        lookAhead++
      }
      if (lookAhead < lines.length && parseListLine(lines[lookAhead])) {
        i = lookAhead
        continue
      }
      break
    }

    const parsed = parseListLine(line)
    if (!parsed) {
      // Continuation line of last list item
      if (
        stack.length > 0 &&
        stack[stack.length - 1].items.length > 0 &&
        !isBlockStartLine(lines, i)
      ) {
        const lastItem =
          stack[stack.length - 1].items[
            stack[stack.length - 1].items.length - 1
          ]
        const extra = parseInline(' ' + line.trim(), options, stats)
        lastItem.content = [...lastItem.content, ...extra]
        i++
        continue
      }
      break
    }

    const item: ListItemNode = {
      ordered: parsed.ordered,
      number: parsed.number,
      task: parsed.task,
      content: parseInline(parsed.content, options, stats),
      children: [],
    }

    while (
      stack.length > 1 &&
      parsed.indent <= stack[stack.length - 1].indent
    ) {
      stack.pop()
    }

    const top = stack[stack.length - 1]
    if (parsed.indent > top.indent && top.items.length > 0 && top.indent >= 0) {
      const parentItem = top.items[top.items.length - 1]
      parentItem.children.push(item)
      stack.push({ indent: parsed.indent, items: parentItem.children })
    } else {
      top.items.push(item)
      if (top.indent < 0) {
        stack[0].indent = parsed.indent
      }
    }

    i++
  }

  return {
    block: { type: 'list', ordered: rootOrdered, items: rootItems },
    nextIdx: i,
  }
}

export function parseMarkdownBlocks(
  markdown: string,
  options: FormatterOptions,
  stats: ParseStats
): BlockNode[] {
  const lines = normalizeNewlines(markdown).split('\n')
  const blocks: BlockNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }

    // 1. Fenced code block (``` or ~~~)
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/)
    if (fenceMatch) {
      const fence = fenceMatch[1]
      const fenceChar = fence[0]
      const fenceLen = fence.length
      const lang = fenceMatch[2].trim().split(/\s+/)[0] || ''
      const codeLines: string[] = []
      i++
      while (i < lines.length) {
        const closeLine = lines[i]
        const closeMatch = closeLine.match(/^\s{0,3}(`{3,}|~{3,})\s*$/)
        if (
          closeMatch &&
          closeMatch[1][0] === fenceChar &&
          closeMatch[1].length >= fenceLen
        ) {
          i++
          break
        }
        codeLines.push(closeLine)
        i++
      }
      blocks.push({
        type: 'codeblock',
        lang,
        code: codeLines.join('\n'),
      })
      continue
    }

    // 2. Block math $$...$$ or \[...\]
    if (options.normalizeMath) {
      const trimmed = line.trim()
      if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
        const openDelim = trimmed.startsWith('$$') ? '$$' : '\\['
        const closeDelim = openDelim === '$$' ? '$$' : '\\]'
        if (
          trimmed.length > openDelim.length + closeDelim.length &&
          trimmed.endsWith(closeDelim)
        ) {
          const inner = trimmed.slice(
            openDelim.length,
            trimmed.length - closeDelim.length
          )
          blocks.push({
            type: 'paragraph',
            children: [{ type: 'text', text: normalizeLatexExpression(inner) }],
          })
          i++
          continue
        }
        let j = i + 1
        const mathLines = [trimmed.slice(openDelim.length)]
        let closed = false
        while (j < lines.length) {
          const cur = lines[j].trim()
          if (cur.endsWith(closeDelim)) {
            mathLines.push(cur.slice(0, cur.length - closeDelim.length))
            closed = true
            j++
            break
          }
          mathLines.push(cur)
          j++
        }
        if (closed) {
          blocks.push({
            type: 'paragraph',
            children: [
              {
                type: 'text',
                text: normalizeLatexExpression(mathLines.join(' ')),
              },
            ],
          })
          i = j
          continue
        }
      }
    }

    // 3. ATX Heading
    const heading = parseHeadingLine(line)
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading.level,
        children: parseInline(heading.text, options, stats),
      })
      i++
      continue
    }

    // 4. Horizontal Rule
    if (isHorizontalRuleLine(line)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // 5. GFM Table
    if (line.includes('|') && i + 1 < lines.length) {
      const alignments = parseTableAlignments(lines[i + 1])
      if (alignments !== null) {
        const rawHeaders = splitTableRow(line)
        const colCount = Math.max(rawHeaders.length, alignments.length)
        const normalizedHeaders = Array.from({ length: colCount }, (_, idx) =>
          parseInline(rawHeaders[idx] || '', options, stats)
        )
        const normalizedAligns = Array.from(
          { length: colCount },
          (_, idx) => alignments[idx] ?? null
        )

        const rows: InlineNode[][][] = []
        i += 2
        while (i < lines.length) {
          const rowLine = lines[i]
          if (!rowLine.trim() || !rowLine.includes('|')) break
          if (/^\s{0,3}(`{3,}|~{3,}|#{1,6}\s)/.test(rowLine)) break
          const rawCells = splitTableRow(rowLine)
          const parsedRow = Array.from({ length: colCount }, (_, idx) =>
            parseInline(rawCells[idx] || '', options, stats)
          )
          rows.push(parsedRow)
          i++
        }

        blocks.push({
          type: 'table',
          headers: normalizedHeaders,
          alignments: normalizedAligns,
          rows,
        })
        continue
      }
    }

    // 6. Blockquote
    if (/^\s{0,3}>/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s{0,3}>\s?/, ''))
        i++
      }
      blocks.push({
        type: 'blockquote',
        blocks: parseMarkdownBlocks(quoteLines.join('\n'), options, stats),
      })
      continue
    }

    // 7. List
    if (parseListLine(line)) {
      const { block, nextIdx } = parseListBlock(lines, i, options, stats)
      blocks.push(block)
      i = nextIdx
      continue
    }

    // 8. Paragraph (with Setext heading check)
    const paraLines: string[] = []
    while (i < lines.length && !isBlockStartLine(lines, i)) {
      paraLines.push(lines[i])
      i++
    }
    if (
      paraLines.length === 1 &&
      i < lines.length &&
      /^\s{0,3}(={3,}|-{3,})\s*$/.test(lines[i])
    ) {
      const level: 1 | 2 = lines[i].trim().startsWith('=') ? 1 : 2
      blocks.push({
        type: 'heading',
        level,
        children: parseInline(paraLines[0].trim(), options, stats),
      })
      i++
      continue
    }

    if (paraLines.length > 0) {
      blocks.push({
        type: 'paragraph',
        children: appendParagraphLines(paraLines, options, stats),
      })
    }
  }

  return blocks
}

export function inlineToPlainText(
  nodes: InlineNode[],
  includeLinks = true
): string {
  let out = ''
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        out += node.text
        break
      case 'strong':
      case 'em':
      case 'strike':
        out += inlineToPlainText(node.children, includeLinks)
        break
      case 'code':
        out += node.code
        break
      case 'link': {
        const label = inlineToPlainText(node.label, includeLinks)
        if (!includeLinks || !node.safe || !node.url) {
          out += label
        } else if (label === node.url) {
          out += node.url
        } else {
          out += `${label} (${node.url})`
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
