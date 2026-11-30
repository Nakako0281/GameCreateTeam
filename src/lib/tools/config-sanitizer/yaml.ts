import {
  isAlias,
  isMap,
  isPair,
  isScalar,
  isSeq,
  parseAllDocuments,
  Scalar,
  type Document,
  type Node,
  type ParsedNode,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml'
import {
  DEFAULT_SANITIZE_OPTIONS,
  MAX_DEPTH,
  MAX_NODES,
  MAX_YAML_ALIASES,
  MAX_YAML_DOCS,
  isAlreadyPlaceholder,
  isTemplateReferenceOnly,
  type FindingReason,
  type SanitizeOptions,
} from './types'
import {
  FindingTracker,
  URL_SCHEME_RE,
  sanitizeStringValue,
  shouldMaskWholeValueAsSecret,
} from './secrets'
import { sanitizeJsonValue } from './json'

export function tryParseYamlDocuments(source: string): {
  ok: boolean
  docs: Document.Parsed[]
  errorMsg: string | null
  resourceExhausted?: boolean
} {
  try {
    const docs = parseAllDocuments(source, {
      schema: 'core',
      strict: true,
      prettyErrors: true,
    })
    if (docs.length === 0 || ('empty' in docs && docs.empty)) {
      return { ok: false, docs: [], errorMsg: 'YAMLドキュメントが空です。' }
    }
    if (docs.length > MAX_YAML_DOCS) {
      return {
        ok: false,
        docs: [],
        errorMsg: `YAMLドキュメント数が上限（${MAX_YAML_DOCS}件）を超えています。`,
        resourceExhausted: true,
      }
    }
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i]
      if (doc.errors.length > 0) {
        const first = doc.errors[0]
        const pos = first.linePos?.[0]
        const loc = pos ? `（${pos.line}行目 ${pos.col}列目付近）` : ''
        return {
          ok: false,
          docs: [],
          errorMsg: `YAML構文エラー${loc}: ${first.code}`,
        }
      }
      // Billion Laughs / Alias Bomb を YAML->YAML 含め全パスで事前遮断
      doc.toJS({ maxAliasCount: MAX_YAML_ALIASES, mapAsMap: true })
    }
    return { ok: true, docs, errorMsg: null }
  } catch (err) {
    const isAliasAttack = err instanceof Error && /alias/i.test(err.message)
    const message = isAliasAttack
      ? `YAMLエイリアス展開が安全上限（${MAX_YAML_ALIASES}）を超えたため処理を中断しました。`
      : 'YAMLの解析中にエラーが発生しました。'
    return {
      ok: false,
      docs: [],
      errorMsg: message,
      resourceExhausted: isAliasAttack,
    }
  }
}

export function getScalarText(node: unknown): string | null {
  if (!isScalar(node)) return null
  if (node.value === null || node.value === undefined) return null
  return String(node.value)
}

export function updateYamlScalar(scalar: Scalar, replacement: string): void {
  if (
    scalar.type === Scalar.BLOCK_LITERAL ||
    scalar.type === Scalar.BLOCK_FOLDED
  ) {
    scalar.type = replacement === '' ? Scalar.QUOTE_DOUBLE : Scalar.PLAIN
  } else if (replacement === '') {
    scalar.type = Scalar.QUOTE_DOUBLE
  }
  scalar.value = replacement
}

export function sanitizeYamlAstNode(
  doc: Document.Parsed,
  node: Node | null | undefined,
  tracker: FindingTracker,
  options: SanitizeOptions,
  path: string,
  leafKey: string,
  depth: number,
  nodeCounter: { count: number },
  forceMaskAll: boolean,
  secretAliasTargets: Map<
    Node,
    { reason: FindingReason; path: string; hint: string }
  >
): void {
  if (!node) return
  nodeCounter.count += 1
  if (nodeCounter.count > MAX_NODES) {
    throw new Error(
      `YAMLノード数が上限（${MAX_NODES.toLocaleString()}件）を超えました。`
    )
  }
  if (depth > MAX_DEPTH) {
    throw new Error(`YAMLネスト深度が上限（${MAX_DEPTH}階層）を超えました。`)
  }

  if (node.commentBefore) {
    node.commentBefore = sanitizeStringValue(
      node.commentBefore,
      tracker,
      options,
      `${path} (コメント)`
    )
  }
  if (node.comment) {
    node.comment = sanitizeStringValue(
      node.comment,
      tracker,
      options,
      `${path} (コメント)`
    )
  }

  if (isAlias(node)) {
    const resolved = node.resolve(doc)
    if (resolved) {
      const keyKind = tracker.classifyKey(leafKey, path)
      if (forceMaskAll) {
        secretAliasTargets.set(resolved, {
          reason: 'k8s-secret',
          path,
          hint: leafKey,
        })
      } else if (keyKind === 'secret-key' || keyKind === 'custom-key') {
        secretAliasTargets.set(resolved, {
          reason: keyKind === 'custom-key' ? 'custom-key' : 'secret-key',
          path,
          hint: leafKey,
        })
      }
    }
    return
  }

  if (isScalar(node)) {
    const val = node.value
    if (val === null || val === undefined) return
    const strVal = String(val)

    if (forceMaskAll) {
      if (!isAlreadyPlaceholder(strVal) && !isTemplateReferenceOnly(strVal)) {
        const rep = tracker.record(strVal, 'k8s-secret', path, leafKey)
        updateYamlScalar(node, rep)
      }
      return
    }

    // 埋め込み JSON（K8s last-applied-configuration 等）
    const trimmed = strVal.trim()
    if (
      depth + 1 < MAX_DEPTH &&
      ((trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']')))
    ) {
      try {
        const embedded = JSON.parse(trimmed)
        if (embedded !== null && typeof embedded === 'object') {
          const sanitized = sanitizeJsonValue(
            embedded,
            tracker,
            options,
            `${path}(JSON)`,
            leafKey,
            depth + 1,
            nodeCounter,
            false
          )
          updateYamlScalar(node, JSON.stringify(sanitized))
          return
        }
      } catch {
        // fallback to normal scalar handling
      }
    }

    if (typeof val === 'string') {
      const keyKind = tracker.classifyKey(leafKey, path)
      const whole = shouldMaskWholeValueAsSecret(
        strVal,
        keyKind,
        tracker,
        options,
        path,
        leafKey
      )
      if (whole.handled) {
        if (whole.result !== strVal) {
          updateYamlScalar(node, whole.result)
        }
        return
      }
      const cleaned = sanitizeStringValue(
        strVal,
        tracker,
        options,
        path,
        leafKey
      )
      if (cleaned !== strVal) {
        updateYamlScalar(node, cleaned)
      }
    } else if (typeof val === 'number') {
      const keyKind = tracker.classifyKey(leafKey, path)
      if (keyKind === 'secret-key' || keyKind === 'custom-key') {
        const rep = tracker.record(
          strVal,
          keyKind === 'custom-key' ? 'custom-key' : 'secret-key',
          path,
          leafKey
        )
        updateYamlScalar(node, rep)
      }
    }
    return
  }

  if (isSeq(node)) {
    const seq = node as YAMLSeq<ParsedNode>
    seq.items.forEach((item, idx) => {
      sanitizeYamlAstNode(
        doc,
        item,
        tracker,
        options,
        `${path}[${idx}]`,
        leafKey,
        depth + 1,
        nodeCounter,
        forceMaskAll,
        secretAliasTargets
      )
    })
    return
  }

  if (isMap(node)) {
    const map = node as YAMLMap<ParsedNode, ParsedNode | null>
    let isK8sSecretMap = false
    let pairNameStr = ''
    let valuePair: (typeof map.items)[number] | null = null

    for (const pair of map.items) {
      if (!isPair(pair)) continue
      const kStr = getScalarText(pair.key)
      if (kStr === 'kind' && getScalarText(pair.value) === 'Secret') {
        isK8sSecretMap = true
      }
      if ((kStr === 'name' || kStr === 'key') && isScalar(pair.value)) {
        pairNameStr = getScalarText(pair.value) || ''
      }
      if (kStr === 'value') {
        valuePair = pair
      }
    }

    const pairNameKind = pairNameStr
      ? tracker.classifyKey(pairNameStr, `${path}.${pairNameStr}`)
      : null

    for (const pair of map.items) {
      if (!isPair(pair)) continue
      const kStr = getScalarText(pair.key) || ''
      const childPath = path ? `${path}.${kStr}` : kStr

      if (
        valuePair === pair &&
        pairNameKind !== null &&
        (pairNameKind === 'secret-key' || pairNameKind === 'custom-key') &&
        pair.value
      ) {
        if (isAlias(pair.value)) {
          const target = pair.value.resolve(doc)
          if (target) {
            secretAliasTargets.set(target, {
              reason: 'env-pair',
              path: `${path}.${pairNameStr}`,
              hint: pairNameStr,
            })
          }
          continue
        }
        if (
          isScalar(pair.value) &&
          pair.value.value !== null &&
          pair.value.value !== undefined
        ) {
          const rawStr = String(pair.value.value)
          if (!isAlreadyPlaceholder(rawStr) && !isTemplateReferenceOnly(rawStr)) {
            URL_SCHEME_RE.lastIndex = 0
            if (URL_SCHEME_RE.test(rawStr)) {
              const maskedUrl = sanitizeStringValue(
                rawStr,
                tracker,
                options,
                `${path}.${pairNameStr}`,
                pairNameStr
              )
              updateYamlScalar(pair.value, maskedUrl)
            } else {
              const rep = tracker.record(
                rawStr,
                'env-pair',
                `${path}.${pairNameStr}`,
                pairNameStr
              )
              updateYamlScalar(pair.value, rep)
            }
            continue
          }
        }
      }

      const childForceMask =
        forceMaskAll ||
        (isK8sSecretMap && (kStr === 'data' || kStr === 'stringData'))

      sanitizeYamlAstNode(
        doc,
        pair.value,
        tracker,
        options,
        childPath,
        kStr,
        depth + 1,
        nodeCounter,
        childForceMask,
        secretAliasTargets
      )
    }
  }
}

export function enforceSecretAliasTargets(
  doc: Document.Parsed,
  secretAliasTargets: Map<
    Node,
    { reason: FindingReason; path: string; hint: string }
  >,
  tracker: FindingTracker
): void {
  for (const [targetNode, meta] of secretAliasTargets.entries()) {
    if (isScalar(targetNode)) {
      const val = targetNode.value
      if (val === null || val === undefined) continue
      const strVal = String(val)
      if (!isAlreadyPlaceholder(strVal) && !isTemplateReferenceOnly(strVal)) {
        const rep = tracker.record(strVal, meta.reason, meta.path, meta.hint)
        updateYamlScalar(targetNode, rep)
      }
    } else if (isMap(targetNode) || isSeq(targetNode)) {
      const fakeSet = new Map<
        Node,
        { reason: FindingReason; path: string; hint: string }
      >()
      sanitizeYamlAstNode(
        doc,
        targetNode,
        tracker,
        DEFAULT_SANITIZE_OPTIONS,
        meta.path,
        meta.hint,
        0,
        { count: 0 },
        true,
        fakeSet
      )
    }
  }
}
