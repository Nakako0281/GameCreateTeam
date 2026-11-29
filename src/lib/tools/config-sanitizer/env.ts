import { MAX_DEPTH, type SanitizeOptions } from './types'
import {
  FindingTracker,
  getSafeOwnKeys,
  getSafeOwnProp,
  sanitizeStringValue,
  shouldMaskWholeValueAsSecret,
  toEnvConstName,
} from './secrets'

export interface EnvEntry {
  kind: 'blank' | 'comment' | 'kv' | 'raw'
  rawLine: string
  prefix?: string
  key?: string
  quote?: 'none' | 'double' | 'single'
  value?: string
  inlineComment?: string
}

export function parseEnvEntries(source: string): EnvEntry[] {
  const lines = source.split(/\r?\n/)
  const entries: EnvEntry[] = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) {
      entries.push({ kind: 'blank', rawLine: line })
      i += 1
      continue
    }
    if (trimmed.startsWith('#')) {
      entries.push({ kind: 'comment', rawLine: line })
      i += 1
      continue
    }

    const kvMatch = line.match(
      /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_.-]*)(\s*=\s*)(.*)$/
    )
    if (!kvMatch) {
      entries.push({ kind: 'raw', rawLine: line })
      i += 1
      continue
    }

    const [, leadPrefix, key, eqPart, rest] = kvMatch
    const firstNonSpace = rest.trimStart()

    if (firstNonSpace.startsWith('"') || firstNonSpace.startsWith("'")) {
      const quoteChar = firstNonSpace[0] as '"' | "'"
      const quoteKind = quoteChar === '"' ? 'double' : 'single'
      const buffer = firstNonSpace.slice(1)
      let val = ''
      let closed = false
      let inlineComment = ''

      const scanQuoted = (chunk: string): { done: boolean; after: string } => {
        let escaped = false
        for (let pos = 0; pos < chunk.length; pos++) {
          const ch = chunk[pos]
          if (quoteKind === 'double') {
            if (escaped) {
              val += '\\' + ch
              escaped = false
              continue
            }
            if (ch === '\\') {
              escaped = true
              continue
            }
          }
          if (ch === quoteChar) {
            return { done: true, after: chunk.slice(pos + 1) }
          }
          val += ch
        }
        if (escaped) {
          val += '\\'
        }
        return { done: false, after: '' }
      }

      const firstScan = scanQuoted(buffer)
      if (firstScan.done) {
        closed = true
        inlineComment = firstScan.after
      } else {
        while (!closed && i + 1 < lines.length) {
          i += 1
          val += '\n'
          const nextScan = scanQuoted(lines[i])
          if (nextScan.done) {
            closed = true
            inlineComment = nextScan.after
          }
        }
      }

      entries.push({
        kind: 'kv',
        rawLine: line,
        prefix: `${leadPrefix}${key}${eqPart}`,
        key,
        quote: quoteKind,
        value: val,
        inlineComment,
      })
      i += 1
      continue
    }

    // 無クォート値：空白＋# でインラインコメント分離（DB_PASS=abc#123 の途中の#は保護）
    let value = rest
    let inlineComment = ''
    const commentIdx = rest.search(/\s+#/)
    if (commentIdx >= 0) {
      value = rest.slice(0, commentIdx)
      inlineComment = rest.slice(commentIdx)
    }

    entries.push({
      kind: 'kv',
      rawLine: line,
      prefix: `${leadPrefix}${key}${eqPart}`,
      key,
      quote: 'none',
      value: value.trimEnd(),
      inlineComment,
    })
    i += 1
  }

  return entries
}

export function looksLikeEnv(source: string): boolean {
  if (/^\s*---(?:\s|$)/m.test(source)) return false
  const entries = parseEnvEntries(source)
  let kvLines = 0
  let rawLines = 0
  for (const entry of entries) {
    if (entry.kind === 'kv') {
      kvLines += 1
    } else if (entry.kind === 'raw') {
      if (/^[A-Za-z0-9._-]+\s*:\s+/.test(entry.rawLine.trim())) {
        return false
      }
      rawLines += 1
    }
  }
  return kvLines >= 1 && kvLines >= rawLines
}

export function formatEnvValueSafely(
  value: string,
  originalQuote: 'none' | 'double' | 'single'
): string {
  if (value === '') {
    return originalQuote === 'double'
      ? '""'
      : originalQuote === 'single'
        ? "''"
        : ''
  }
  if (originalQuote === 'double') {
    const escaped = value.replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')
    return `"${escaped}"`
  }
  if (originalQuote === 'single') {
    if (!value.includes("'") && !value.includes('\n')) {
      return `'${value}'`
    }
    const escaped = value.replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')
    return `"${escaped}"`
  }
  // 無クォート時でも <REDACTED> や空白・# を含む場合はシェルリダイレクト防止のためクォートする
  if (/[<>\s#"'`$&;|\\]/.test(value)) {
    const escaped = value.replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')
    return `"${escaped}"`
  }
  return value
}

export function sanitizeEnvEntries(
  source: string,
  tracker: FindingTracker,
  options: SanitizeOptions
): {
  lines: string[]
  flatRecords: Array<{ key: string; value: string }>
} {
  const entries = parseEnvEntries(source)
  const lines: string[] = []
  const flatRecords: Array<{ key: string; value: string }> = []

  entries.forEach((entry, idx) => {
    const lineNum = idx + 1
    if (entry.kind === 'blank') {
      lines.push(entry.rawLine)
      return
    }
    if (entry.kind === 'comment' || entry.kind === 'raw') {
      lines.push(
        sanitizeStringValue(entry.rawLine, tracker, options, `L${lineNum}`)
      )
      return
    }

    const key = entry.key || ''
    const rawVal = entry.value ?? ''
    const quote = entry.quote || 'none'
    const keyKind = tracker.classifyKey(key, key)

    const wholeCheck = shouldMaskWholeValueAsSecret(
      rawVal,
      keyKind,
      tracker,
      options,
      key,
      key
    )
    let sanitizedVal: string
    if (wholeCheck.handled) {
      sanitizedVal = wholeCheck.result
    } else {
      sanitizedVal = sanitizeStringValue(rawVal, tracker, options, key, key)
    }

    let sanitizedComment = entry.inlineComment || ''
    if (sanitizedComment) {
      sanitizedComment = sanitizeStringValue(
        sanitizedComment,
        tracker,
        options,
        `${key} (コメント)`
      )
    }

    const outLineVal =
      sanitizedVal === rawVal &&
      quote === 'none' &&
      sanitizedComment === (entry.inlineComment || '')
        ? rawVal
        : formatEnvValueSafely(sanitizedVal, quote)
    lines.push(`${entry.prefix}${outLineVal}${sanitizedComment}`)
    flatRecords.push({ key, value: sanitizedVal })
  })

  return { lines, flatRecords }
}

export function flattenToEnvLines(
  value: unknown,
  prefix: string,
  outLines: string[],
  depth = 0
): void {
  if (depth > MAX_DEPTH) {
    throw new Error(`フラット化深度が上限（${MAX_DEPTH}階層）を超えました。`)
  }
  if (value === null || value === undefined) {
    if (prefix) outLines.push(`${prefix}=`)
    return
  }
  if (typeof value !== 'object') {
    const str = String(value)
    outLines.push(`${prefix || 'VALUE'}=${formatEnvValueSafely(str, 'none')}`)
    return
  }
  if (Array.isArray(value)) {
    const serialized = JSON.stringify(value)
    outLines.push(
      `${prefix || 'ITEMS'}=${formatEnvValueSafely(serialized, 'double')}`
    )
    return
  }
  const rec = value as Record<string, unknown>
  const keys = getSafeOwnKeys(rec)
  if (keys.length === 0 && prefix) {
    outLines.push(`${prefix}={}`)
    return
  }
  for (const k of keys) {
    const childVal = getSafeOwnProp(rec, k)
    const seg = toEnvConstName(k)
    const nextPrefix = prefix ? `${prefix}_${seg}` : seg
    if (
      childVal !== null &&
      typeof childVal === 'object' &&
      !Array.isArray(childVal)
    ) {
      flattenToEnvLines(childVal, nextPrefix, outLines, depth + 1)
    } else {
      flattenToEnvLines(childVal, nextPrefix, outLines, depth + 1)
    }
  }
}
