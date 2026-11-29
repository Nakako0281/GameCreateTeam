import {
  MAX_DEPTH,
  MAX_NODES,
  isAlreadyPlaceholder,
  isTemplateReferenceOnly,
  type SanitizeOptions,
} from './types'
import {
  FindingTracker,
  URL_SCHEME_RE,
  getSafeOwnKeys,
  getSafeOwnProp,
  safeSetProperty,
  sanitizeStringValue,
  shouldMaskWholeValueAsSecret,
} from './secrets'

/**
 * JSONC (//・/* *\/ コメント、末尾カンマ) を文字列リテラル外でのみ安全除去する
 */
export function stripJsoncCommentsAndTrailingCommas(source: string): string {
  let noComments = ''
  let inString = false
  let escaped = false
  let i = 0

  while (i < source.length) {
    const ch = source[i]
    const next = source[i + 1]

    if (inString) {
      noComments += ch
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      i += 1
      continue
    }

    if (ch === '"') {
      inString = true
      noComments += ch
      i += 1
      continue
    }

    if (ch === '/' && next === '/') {
      i += 2
      while (i < source.length && source[i] !== '\n') {
        i += 1
      }
      continue
    }

    if (ch === '/' && next === '*') {
      i += 2
      while (
        i < source.length &&
        !(source[i] === '*' && source[i + 1] === '/')
      ) {
        i += 1
      }
      i = Math.min(source.length, i + 2)
      continue
    }

    noComments += ch
    i += 1
  }

  // 文字列リテラル外の末尾カンマを除去
  let result = ''
  inString = false
  escaped = false
  for (let idx = 0; idx < noComments.length; idx++) {
    const ch = noComments[idx]
    if (inString) {
      result += ch
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      result += ch
      continue
    }
    if (ch === ',') {
      let look = idx + 1
      while (look < noComments.length && /\s/.test(noComments[look])) {
        look += 1
      }
      if (noComments[look] === '}' || noComments[look] === ']') {
        continue
      }
    }
    result += ch
  }

  return result
}

export function tryParseJson(source: string): {
  ok: boolean
  value: unknown
  usedJsonc: boolean
} {
  try {
    const parsed = JSON.parse(source)
    if (parsed !== null && typeof parsed === 'object') {
      return { ok: true, value: parsed, usedJsonc: false }
    }
  } catch {
    // fallback to JSONC
  }
  try {
    const stripped = stripJsoncCommentsAndTrailingCommas(source)
    const parsed = JSON.parse(stripped)
    if (parsed !== null && typeof parsed === 'object') {
      return { ok: true, value: parsed, usedJsonc: true }
    }
  } catch {
    // ignore
  }
  return { ok: false, value: null, usedJsonc: false }
}

export function looksLikeJsonl(source: string): boolean {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lines.length < 2) return false
  let jsonLineCount = 0
  for (const line of lines.slice(0, 100)) {
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        const parsed = JSON.parse(line)
        if (
          parsed !== null &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed)
        ) {
          jsonLineCount += 1
        }
      } catch {
        // non-JSON line allowed in mixed logs
      }
    }
  }
  return (
    jsonLineCount >= 2 && jsonLineCount * 2 >= Math.min(lines.length, 100)
  )
}

export function sanitizeJsonValue(
  node: unknown,
  tracker: FindingTracker,
  options: SanitizeOptions,
  path: string,
  leafKey: string,
  depth: number,
  nodeCounter: { count: number },
  forceMaskAll = false
): unknown {
  nodeCounter.count += 1
  if (nodeCounter.count > MAX_NODES) {
    throw new Error(
      `ノード数が上限（${MAX_NODES.toLocaleString()}件）を超えました。`
    )
  }
  if (depth > MAX_DEPTH) {
    throw new Error(`ネスト深度が上限（${MAX_DEPTH}階層）を超えました。`)
  }

  if (node === null || node === undefined) {
    return node
  }

  if (typeof node === 'string') {
    if (forceMaskAll) {
      if (isAlreadyPlaceholder(node) || isTemplateReferenceOnly(node)) {
        return node
      }
      return tracker.record(node, 'k8s-secret', path, leafKey)
    }

    // 埋め込み JSON 文字列（例: last-applied-configuration）
    const trimmed = node.trim()
    if (
      depth + 1 < MAX_DEPTH &&
      ((trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']')))
    ) {
      try {
        const embedded = JSON.parse(trimmed)
        if (embedded !== null && typeof embedded === 'object') {
          const sanitizedEmbedded = sanitizeJsonValue(
            embedded,
            tracker,
            options,
            `${path}(JSON)`,
            leafKey,
            depth + 1,
            nodeCounter,
            false
          )
          return JSON.stringify(sanitizedEmbedded)
        }
      } catch {
        // treat as plain string
      }
    }

    const keyKind = tracker.classifyKey(leafKey, path)
    const whole = shouldMaskWholeValueAsSecret(
      node,
      keyKind,
      tracker,
      options,
      path,
      leafKey
    )
    if (whole.handled) {
      return whole.result
    }
    return sanitizeStringValue(node, tracker, options, path, leafKey)
  }

  if (typeof node === 'number' || typeof node === 'boolean') {
    if (forceMaskAll) {
      return tracker.record(String(node), 'k8s-secret', path, leafKey)
    }
    const keyKind = tracker.classifyKey(leafKey, path)
    if (
      typeof node === 'number' &&
      (keyKind === 'secret-key' || keyKind === 'custom-key')
    ) {
      return tracker.record(
        String(node),
        keyKind === 'custom-key' ? 'custom-key' : 'secret-key',
        path,
        leafKey
      )
    }
    return node
  }

  if (Array.isArray(node)) {
    return node.map((item, idx) =>
      sanitizeJsonValue(
        item,
        tracker,
        options,
        `${path}[${idx}]`,
        leafKey,
        depth + 1,
        nodeCounter,
        forceMaskAll
      )
    )
  }

  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>
    const keys = getSafeOwnKeys(rec)
    const isK8sSecretObj = getSafeOwnProp(rec, 'kind') === 'Secret'

    // { name/key: "DB_PASSWORD", value: "..." } パターン検出
    const pairNameVal =
      getSafeOwnProp(rec, 'name') ?? getSafeOwnProp(rec, 'key')
    const hasPairValue = Object.prototype.hasOwnProperty.call(rec, 'value')
    let pairNameKind:
      | 'ignore'
      | 'custom-key'
      | 'secret-key'
      | 'public'
      | 'neutral'
      | null = null
    let pairNameStr = ''
    if (hasPairValue && typeof pairNameVal === 'string') {
      pairNameStr = pairNameVal
      pairNameKind = tracker.classifyKey(pairNameStr, `${path}.${pairNameStr}`)
    }

    const out: Record<string, unknown> = {}
    for (const k of keys) {
      const rawVal = getSafeOwnProp(rec, k)
      const childPath = path ? `${path}.${k}` : k

      if (
        k === 'value' &&
        pairNameKind !== null &&
        (pairNameKind === 'secret-key' || pairNameKind === 'custom-key') &&
        rawVal !== null &&
        rawVal !== undefined &&
        typeof rawVal !== 'object'
      ) {
        const strVal = String(rawVal)
        if (!isAlreadyPlaceholder(strVal) && !isTemplateReferenceOnly(strVal)) {
          URL_SCHEME_RE.lastIndex = 0
          if (URL_SCHEME_RE.test(strVal)) {
            const masked = sanitizeStringValue(
              strVal,
              tracker,
              options,
              `${path}.${pairNameStr}`,
              pairNameStr
            )
            safeSetProperty(out, k, masked)
            continue
          }
          const rep = tracker.record(
            strVal,
            'env-pair',
            `${path}.${pairNameStr}`,
            pairNameStr
          )
          safeSetProperty(out, k, rep)
          continue
        }
      }

      const childForceMask =
        forceMaskAll || (isK8sSecretObj && (k === 'data' || k === 'stringData'))
      const sanitizedChild = sanitizeJsonValue(
        rawVal,
        tracker,
        options,
        childPath,
        k,
        depth + 1,
        nodeCounter,
        childForceMask
      )
      safeSetProperty(out, k, sanitizedChild)
    }
    return out
  }

  return node
}
