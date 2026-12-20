import { isMap, isSeq, stringify as yamlStringify, type Node } from 'yaml'
import {
  DEFAULT_SANITIZE_OPTIONS,
  MAX_OUTPUT_BYTES,
  MAX_YAML_ALIASES,
  createEmptyCounts,
  isAlreadyPlaceholder,
  isTemplateReferenceOnly,
  utf8ByteLength,
  validateRawInput,
  type DetectedFormat,
  type FindingReason,
  type SanitizeOptions,
  type SanitizeResult,
} from './types'
import {
  FindingTracker,
  mapTreeToSafeObject,
  replacePemBlocks,
  safeSetProperty,
  sanitizeStringValue,
  shouldMaskWholeValueAsSecret,
} from './secrets'
import {
  flattenToEnvLines,
  looksLikeEnv,
  sanitizeEnvEntries,
} from './env'
import { looksLikeJsonl, sanitizeJsonValue, tryParseJson } from './json'
import {
  enforceSecretAliasTargets,
  sanitizeYamlAstNode,
  tryParseYamlDocuments,
} from './yaml'

export * from './types'

export function detectFormat(source: string): {
  format: DetectedFormat
  usedJsonc: boolean
  error?: string
} {
  const trimmed = source.trim()
  if (!trimmed) return { format: 'log', usedJsonc: false }

  if (
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('//')
  ) {
    const jsonCheck = tryParseJson(trimmed)
    if (jsonCheck.ok) {
      return { format: 'json', usedJsonc: jsonCheck.usedJsonc }
    }
  }

  if (looksLikeJsonl(trimmed)) {
    return { format: 'jsonl', usedJsonc: false }
  }

  if (looksLikeEnv(trimmed)) {
    return { format: 'env', usedJsonc: false }
  }

  const yamlCheck = tryParseYamlDocuments(trimmed)
  if (yamlCheck.resourceExhausted && yamlCheck.errorMsg) {
    return { format: 'yaml', usedJsonc: false, error: yamlCheck.errorMsg }
  }
  if (yamlCheck.ok) {
    const hasStructuredDoc = yamlCheck.docs.some(
      (doc) => isMap(doc.contents) || isSeq(doc.contents)
    )
    if (hasStructuredDoc) {
      return { format: 'yaml', usedJsonc: false }
    }
  }

  return { format: 'log', usedJsonc: false }
}

export function sanitizeConfig(
  input: string,
  partialOptions: Partial<SanitizeOptions> = {}
): SanitizeResult {
  const options: SanitizeOptions = {
    ...DEFAULT_SANITIZE_OPTIONS,
    ...partialOptions,
  }

  const baseEmpty = (
    detected: DetectedFormat = 'log',
    error: string | null = null
  ): SanitizeResult => ({
    output: '',
    detectedFormat: detected,
    effectiveOutputFormat: detected,
    usedJsoncFallback: false,
    findings: [],
    totalMasked: 0,
    countsByReason: createEmptyCounts(),
    error,
    warning: null,
    canConvert: detected !== 'log' && detected !== 'jsonl',
  })

  if (!input.trim()) {
    return baseEmpty('log', null)
  }

  const validationError = validateRawInput(input)
  if (validationError) {
    return baseEmpty('log', validationError)
  }

  let detectedFormat: DetectedFormat = 'log'
  let usedJsoncFallback = false

  if (options.inputFormat === 'auto') {
    const det = detectFormat(input)
    if (det.error) {
      return baseEmpty(det.format, det.error)
    }
    detectedFormat = det.format
    usedJsoncFallback = det.usedJsonc
  } else {
    detectedFormat = options.inputFormat
  }

  const tracker = new FindingTracker(options)
  const canConvert = detectedFormat !== 'log' && detectedFormat !== 'jsonl'
  const effectiveOutputFormat: DetectedFormat =
    !canConvert || options.outputFormat === 'same'
      ? detectedFormat
      : options.outputFormat

  try {
    let output = ''
    let warning: string | null = null

    if (detectedFormat === 'env') {
      const { lines, flatRecords } = sanitizeEnvEntries(input, tracker, options)
      if (effectiveOutputFormat === 'env') {
        output = lines.join('\n')
      } else if (effectiveOutputFormat === 'json') {
        const obj: Record<string, string> = {}
        for (const rec of flatRecords) {
          safeSetProperty(obj, rec.key, rec.value)
        }
        output = JSON.stringify(obj, null, 2)
        warning = 'JSON変換時は .env のコメント行や空行は保持されません。'
      } else {
        const obj: Record<string, string> = {}
        for (const rec of flatRecords) {
          safeSetProperty(obj, rec.key, rec.value)
        }
        output = yamlStringify(obj)
        warning = 'YAML変換時は .env のコメント行や空行は保持されません。'
      }
    } else if (detectedFormat === 'json') {
      const parsed = tryParseJson(input)
      if (!parsed.ok) {
        return baseEmpty(
          'json',
          'JSONとして解析できませんでした（構文エラー）。ログ形式に切り替えると行単位で強制サニタイズできます。'
        )
      }
      usedJsoncFallback = parsed.usedJsonc
      const sanitizedObj = sanitizeJsonValue(
        parsed.value,
        tracker,
        options,
        '',
        '',
        0,
        { count: 0 },
        false
      )
      if (effectiveOutputFormat === 'json') {
        output = JSON.stringify(sanitizedObj, null, 2)
      } else if (effectiveOutputFormat === 'yaml') {
        output = yamlStringify(sanitizedObj)
      } else {
        const envLines: string[] = []
        flattenToEnvLines(sanitizedObj, '', envLines)
        output = envLines.join('\n')
        warning =
          'ネストしたJSONキーは UPPER_SNAKE_CASE にフラット化され、配列はJSON文字列として出力されます。'
      }
    } else if (detectedFormat === 'yaml') {
      const yamlCheck = tryParseYamlDocuments(input)
      if (!yamlCheck.ok) {
        return baseEmpty(
          'yaml',
          `${yamlCheck.errorMsg || 'YAML解析エラー'} ログ形式に切り替えると行単位で強制サニタイズできます。`
        )
      }
      const nodeCounter = { count: 0 }
      for (let dIdx = 0; dIdx < yamlCheck.docs.length; dIdx++) {
        const doc = yamlCheck.docs[dIdx]
        const docPrefix = yamlCheck.docs.length > 1 ? `doc[${dIdx + 1}]` : ''
        if (doc.commentBefore) {
          doc.commentBefore = sanitizeStringValue(
            doc.commentBefore,
            tracker,
            options,
            `${docPrefix || 'doc'} (コメント)`
          )
        }
        if (doc.comment) {
          doc.comment = sanitizeStringValue(
            doc.comment,
            tracker,
            options,
            `${docPrefix || 'doc'} (コメント)`
          )
        }
        const secretAliasTargets = new Map<
          Node,
          { reason: FindingReason; path: string; hint: string }
        >()
        sanitizeYamlAstNode(
          doc,
          doc.contents,
          tracker,
          options,
          docPrefix,
          '',
          0,
          nodeCounter,
          false,
          secretAliasTargets
        )
        enforceSecretAliasTargets(doc, secretAliasTargets, tracker)
      }

      if (effectiveOutputFormat === 'yaml') {
        output = yamlCheck.docs
          .map((doc, idx) => {
            const rendered = doc.toString().trimEnd()
            if (idx > 0 && !/^---(?:\s|$)/.test(rendered)) {
              return `---\n${rendered}`
            }
            return rendered
          })
          .join('\n')
      } else {
        const safeDocs = yamlCheck.docs.map((doc) =>
          mapTreeToSafeObject(
            doc.toJS({ maxAliasCount: MAX_YAML_ALIASES, mapAsMap: true })
          )
        )
        if (effectiveOutputFormat === 'json') {
          output = JSON.stringify(
            safeDocs.length === 1 ? safeDocs[0] : safeDocs,
            null,
            2
          )
          warning =
            'JSON変換時はYAMLのコメントが削除され、複数ドキュメントはJSON配列へまとめられます。'
        } else {
          const envLines: string[] = []
          safeDocs.forEach((docVal, dIdx) => {
            if (safeDocs.length > 1) {
              if (dIdx > 0) envLines.push('')
              envLines.push(`# --- Document ${dIdx + 1} ---`)
            }
            flattenToEnvLines(docVal, '', envLines)
          })
          output = envLines.join('\n')
          warning =
            'ネストしたYAMLキーは UPPER_SNAKE_CASE にフラット化され、配列はJSON文字列として出力されます。'
        }
      }
    } else if (detectedFormat === 'jsonl') {
      const lines = input.split(/\r?\n/)
      const nodeCounter = { count: 0 }
      const outLines = lines.map((line, idx) => {
        const lineNum = idx + 1
        const trimmed = line.trim()
        if (!trimmed) return line
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (parsed !== null && typeof parsed === 'object') {
              const sanitized = sanitizeJsonValue(
                parsed,
                tracker,
                options,
                `L${lineNum}`,
                '',
                0,
                nodeCounter,
                false
              )
              return JSON.stringify(sanitized)
            }
          } catch {
            // 非JSON行はログスキャンへ安全フォールバック
          }
        }
        return sanitizeStringValue(line, tracker, options, `L${lineNum}`)
      })
      output = outLines.join('\n')
    } else {
      // log（プレーンエラーログ・HTTPリクエスト・スタックトレース）
      // 複数行PEMがログ内にまたがる場合にも対応するため、まず全文でPEMブロックを線形置換してから行別（JSON行またはKey=Value・ヘッダ）も走査
      const pemCleaned = replacePemBlocks(input, tracker, 'log')
      const nodeCounter = { count: 0 }
      const cleanedLines = pemCleaned.split(/\r?\n/).map((line, idx) => {
        const lineNum = idx + 1
        const trimmed = line.trim()
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (parsed !== null && typeof parsed === 'object') {
              const sanitized = sanitizeJsonValue(
                parsed,
                tracker,
                options,
                `L${lineNum}`,
                '',
                0,
                nodeCounter,
                false
              )
              return JSON.stringify(sanitized)
            }
          } catch {
            // 非JSON行として通常のログスキャンへ継続
          }
        }
        let cur = sanitizeStringValue(line, tracker, options, `L${lineNum}`)
        // ログ中の key=value / key: value 形式も安全にマスク（直前がハイフン等の識別子続きにならないよう境界確認）
        cur = cur.replace(
          /(?<![A-Za-z0-9_.\-\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーＡ-Ｚａ-ｚ])([A-Za-z_\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}Ａ-Ｚａ-ｚ][A-Za-z0-9_.\-\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーＡ-Ｚａ-ｚ]{1,40})(\s*(?:=|:|：|＝)\s*)("[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}\]\r\n、。]+)/gu,
          (
            full,
            kName: string,
            sep: string,
            rawV: string,
            offset: number,
            fullLine: string
          ) => {
            const keyKind = tracker.classifyKey(kName, `L${lineNum}.${kName}`)
            if (keyKind !== 'secret-key' && keyKind !== 'custom-key') {
              return full
            }
            // 直後に既にマスクされたプレースホルダが続く HTTP 認証ヘッダ（Authorization: Basic <REDACTED> 等）は二重置換しない
            if (/^(?:bearer|basic|token|apikey|api-key|digest)$/i.test(rawV)) {
              const afterMatch = fullLine
                .slice(offset + full.length)
                .trimStart()
              // 引用符で囲まれたヘッダ（curl -H "Authorization: Bearer <REDACTED>"）の閉じ引用符などは除いて判定する
              const firstTokenAfter = (afterMatch.split(/\s/)[0] || '').replace(/["'`,;)}\]]+$/, '')
              if (isAlreadyPlaceholder(firstTokenAfter)) {
                return full
              }
            }
            if (
              rawV.includes('<REDACTED>') ||
              /<SECRET_\d+>/.test(rawV) ||
              rawV.includes('YOUR_')
            ) {
              return full
            }
            const quote =
              (rawV.startsWith('"') && rawV.endsWith('"')) ||
              (rawV.startsWith("'") && rawV.endsWith("'"))
                ? rawV[0]
                : ''
            const inner = quote ? rawV.slice(1, -1) : rawV
            if (
              !inner ||
              isAlreadyPlaceholder(inner) ||
              isTemplateReferenceOnly(inner)
            ) {
              return full
            }
            const whole = shouldMaskWholeValueAsSecret(
              inner,
              keyKind,
              tracker,
              options,
              `L${lineNum}.${kName}`,
              kName
            )
            return `${kName}${sep}${quote}${whole.result}${quote}`
          }
        )
        return cur
      })
      output = cleanedLines.join('\n')
    }

    if (utf8ByteLength(output) > MAX_OUTPUT_BYTES) {
      return baseEmpty(
        detectedFormat,
        '変換後の出力サイズが安全上限（5MB）を超えたため中断しました。入力を分割してください。'
      )
    }

    if (usedJsoncFallback && !warning) {
      warning =
        'コメント・末尾カンマ付きJSON（JSONC）として読み込み、標準JSON形式で整形しました。'
    }

    const summary = tracker.getSummary()
    return {
      output,
      detectedFormat,
      effectiveOutputFormat,
      usedJsoncFallback,
      findings: summary.findings,
      totalMasked: summary.totalMasked,
      countsByReason: summary.countsByReason,
      error: null,
      warning,
      canConvert,
    }
  } catch (err) {
    return baseEmpty(
      detectedFormat,
      err instanceof Error ? err.message : '処理中に予期しないエラーが発生しました。'
    )
  }
}
