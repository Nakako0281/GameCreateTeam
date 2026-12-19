import {
  MAX_DEPTH,
  MAX_PEM_BLOCK_LEN,
  createEmptyCounts,
  createMaskedPreview,
  isAlreadyPlaceholder,
  isTemplateReferenceOnly,
  type FindingReason,
  type SanitizeFinding,
  type SanitizeOptions,
} from './types'

export const PEM_LABELS = new Set([
  'PRIVATE KEY',
  'RSA PRIVATE KEY',
  'EC PRIVATE KEY',
  'DSA PRIVATE KEY',
  'OPENSSH PRIVATE KEY',
  'ENCRYPTED PRIVATE KEY',
  'PGP PRIVATE KEY BLOCK',
])

export const PUBLIC_EXACT_KEYS = new Set([
  'node_env',
  'app_env',
  'rails_env',
  'flask_env',
  'env',
  'environment',
  'stage',
  'port',
  'app_port',
  'server_port',
  'host',
  'hostname',
  'app_host',
  'log_level',
  'tz',
  'lang',
  'locale',
  'region',
  'aws_region',
  'aws_default_region',
  'gcp_region',
  'azure_region',
  'public_key',
  'publishable_key',
  'stripe_publishable_key',
  'next_public_stripe_publishable_key',
  'primary_key',
  'foreign_key',
  'sort_key',
  'partition_key',
  'cache_key',
  'routing_key',
  'group_key',
  'idempotency_key',
  'key_name',
  'key_type',
  'key_id',
  'algorithm',
  'auth_mode',
  'token_type',
  'version',
  'app_version',
  'build_id',
  'commit_sha',
  'git_sha',
  'type',
  'kind',
  'apiversion',
  'name',
  'namespace',
  'replicas',
])

export const PUBLIC_PREFIXES = [
  'next_public_',
  'vite_',
  'public_',
  'react_app_public_',
  'nuxt_public_',
]

export const PUBLIC_SUFFIXES = [
  '_timeout',
  '_timeout_ms',
  '_enabled',
  '_disable',
  '_disabled',
  '_port',
  '_host',
  '_hostname',
  '_region',
  '_zone',
  '_mode',
  '_level',
  '_count',
  '_size',
  '_ttl',
  '_limit',
  '_length',
  '_expiry',
  '_expires_in',
  '_duration',
  '_interval',
  '_name',
  '_label',
  '_arn',
  '_prefix',
  '_suffix',
  '_path',
  '_dir',
  '_format',
  '_base_url',
  '_url_base',
]

export const BOOLEAN_PREFIXES = [
  'is_',
  'has_',
  'enable_',
  'use_',
  'allow_',
  'disable_',
]

export const SECRET_EXACT_OR_TOKEN_RE =
  /(?:^|_)(?:password|passwd|passphrase|pass|pwd|pin|pin_code|passcode|otp|totp|secret|private_key|priv_key|signing_key|encryption_key|master_key|api_key|apikey|access_key|access_key_id|secret_key|auth_key|client_secret|webhook_secret|bearer_token|access_token|refresh_token|id_token|auth_token|api_token|jwt|jwt_secret|pat|token|pgpassword|credential|credentials|dsn|connection_string|connection_url|cookie|set_cookie|authorization|webhook_url|slack_webhook|discord_webhook|salt|hmac|tls_key|ssl_key)(?:_|$)/

/**
 * 日本語で書かれた秘匿キー名（例: `パスワード: xxx`・`暗証番号＝1234`）。
 * 「パスワード有効期限」「最大トークン数」のように、秘密そのものではなく設定値を表すキーは除く。
 */
export const JP_SECRET_KEY_RE =
  /(?:パスワード|パスフレーズ|暗証番号|合言葉|あいことば|秘密鍵|シークレット|トークン|APIキー|ＡＰＩキー|認証キー|アクセスキー)/u
export const JP_NON_SECRET_KEY_TAIL_RE =
  /(?:数|上限|下限|期限|期間|有効期間|長さ|文字数|桁数|名|種類|形式|方式|ポリシー|ルール|要件|変更日|更新日|ID|ｉｄ|ＩＤ)$/u

export function isJapaneseSecretKeyName(key: string): boolean {
  const trimmed = key.trim()
  return JP_SECRET_KEY_RE.test(trimmed) && !JP_NON_SECRET_KEY_TAIL_RE.test(trimmed)
}

/** mysql 系コマンドの行（`-u` はユーザー名、`-p<値>` がパスワード） */
export const MYSQL_CLI_RE = /(?:^|[\s;|&(])(?:mysql|mysqldump|mysqladmin|mysqlimport|mariadb|mariadb-dump)(?=\s)/

export const MYSQL_PASSWORD_RE =
  /(^|\s)(-p|--password=)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"'`\r\n]+))/g

export const SENSITIVE_QUERY_PARAMS = new Set([
  'api_key',
  'apikey',
  'access_token',
  'accesstoken',
  'auth_token',
  'authtoken',
  'refresh_token',
  'id_token',
  'token',
  'secret',
  'client_secret',
  'password',
  'passwd',
  'pwd',
  'sig',
  'signature',
  'key',
  'auth',
  'session_id',
  'sessionid',
  'sas',
  'x-amz-signature',
  'x-amz-security-token',
  'x-amz-credential',
  'x-goog-signature',
  'x-goog-credential',
  'private_key',
])

export const COOKIE_ATTRIBUTES = new Set([
  'path',
  'domain',
  'expires',
  'max-age',
  'samesite',
  'secure',
  'httponly',
  'partitioned',
  'priority',
])

export const URL_SCHEME_RE =
  /((?:postgres|postgresql|mysql|mariadb|mongodb|mongodb\+srv|redis|rediss|amqp|amqps|https?|s?ftp|smtps?|ldaps?):\/\/)([^\s"'`<>\]})]+)/gi

export const QUERY_PARAM_RE = /([?&])([A-Za-z0-9_.-]+)=([^&\s"'`<>#)]*)/g

export const AUTH_HEADER_RE =
  /\b(authorization|proxy-authorization)\s*:\s*(bearer|basic|token|apikey|api-key|digest|aws4-hmac-sha256)\s+([^\r\n"'`,}]+)/gi

export const SIMPLE_HEADER_RE =
  /\b(x-api-key|x-auth-token|x-access-token|x-functions-key|x-secret-key|api-key)\s*:\s*([^\s\r\n"';,}]+)/gi

export const COOKIE_HEADER_RE = /\b(cookie|set-cookie)\s*:\s*([^\r\n"']+)/gi

export const CURL_USER_RE =
  /(^|[\s;|&])(-u|--user)(\s+|=)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"'`\r\n]+))/g

export const HIGH_CONFIDENCE_TOKEN_RE =
  /(?<![A-Za-z0-9_-])(?:eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:sk-ant-|sk-proj-|sk-live-|sk-)[A-Za-z0-9_-]{16,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9+/=_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{12,}|SG\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}|npm_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+|https:\/\/discord\.com\/api\/webhooks\/[0-9]+\/[A-Za-z0-9_-]+)(?![A-Za-z0-9_-])/g

export const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g

export const IPV4_RE =
  /(?<![0-9.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![0-9.])/g

export const HIGH_ENTROPY_CANDIDATE_RE =
  /(?<![A-Za-z0-9_+./=-])([A-Za-z0-9_+-]{24,}={0,2})(?![A-Za-z0-9_+./=-])/g

export function normalizeKeyTokens(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
}

export function toEnvConstName(key: string): string {
  const normalized = key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
  return normalized || 'SECRET'
}

export function safeSetProperty(
  target: Record<string, unknown>,
  key: string,
  value: unknown
): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
}

export function getSafeOwnKeys(obj: Record<string, unknown>): string[] {
  return Object.keys(obj)
}

export function getSafeOwnProp(
  obj: Record<string, unknown>,
  key: string
): unknown {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) return undefined
  const desc = Object.getOwnPropertyDescriptor(obj, key)
  return desc ? desc.value : undefined
}

export class FindingTracker {
  private readonly options: SanitizeOptions
  private readonly customKeySet: Set<string>
  private readonly ignoreKeySet: Set<string>
  private readonly secretToIndex = new Map<string, string>()
  private readonly findingsMap = new Map<string, SanitizeFinding>()
  private readonly counts = createEmptyCounts()
  private nextSecretId = 1
  private nextFindingId = 1
  private totalMasked = 0

  constructor(options: SanitizeOptions) {
    this.options = options
    this.customKeySet = new Set(
      options.customSecretKeys.map((k) => k.trim().toLowerCase()).filter(Boolean)
    )
    this.ignoreKeySet = new Set(
      options.ignoreKeys.map((k) => k.trim().toLowerCase()).filter(Boolean)
    )
  }

  isIgnoredKey(keyName: string, fullPath = ''): boolean {
    if (!keyName && !fullPath) return false
    const leaf = keyName.trim().toLowerCase()
    const pathLower = fullPath.trim().toLowerCase()
    const leafNorm = normalizeKeyTokens(keyName)
    return (
      this.ignoreKeySet.has(leaf) ||
      this.ignoreKeySet.has(leafNorm) ||
      (pathLower !== '' && this.ignoreKeySet.has(pathLower))
    )
  }

  isCustomKey(keyName: string, fullPath = ''): boolean {
    if (!keyName && !fullPath) return false
    const leaf = keyName.trim().toLowerCase()
    const pathLower = fullPath.trim().toLowerCase()
    const leafNorm = normalizeKeyTokens(keyName)
    return (
      this.customKeySet.has(leaf) ||
      this.customKeySet.has(leafNorm) ||
      (pathLower !== '' && this.customKeySet.has(pathLower))
    )
  }

  classifyKey(
    keyName: string,
    fullPath = ''
  ): 'ignore' | 'custom-key' | 'secret-key' | 'public' | 'neutral' {
    if (this.isIgnoredKey(keyName, fullPath)) return 'ignore'
    if (this.isCustomKey(keyName, fullPath)) return 'custom-key'

    if (isJapaneseSecretKeyName(keyName)) return 'secret-key'

    const norm = normalizeKeyTokens(keyName)
    if (!norm) return 'neutral'

    if (this.options.protectPublicKeys) {
      if (PUBLIC_EXACT_KEYS.has(norm)) return 'public'
      if (PUBLIC_PREFIXES.some((p) => norm.startsWith(p))) return 'public'
      if (PUBLIC_SUFFIXES.some((s) => norm.endsWith(s))) return 'public'
      if (BOOLEAN_PREFIXES.some((p) => norm.startsWith(p))) return 'public'
      if (
        (norm.endsWith('_url') ||
          norm.endsWith('_uri') ||
          norm.endsWith('_endpoint')) &&
        !norm.includes('webhook') &&
        !norm.includes('connection') &&
        !norm.includes('database') &&
        !norm.includes('postgres') &&
        !norm.includes('redis') &&
        !norm.includes('mongo')
      ) {
        return 'public'
      }
    }

    if (SECRET_EXACT_OR_TOKEN_RE.test(norm)) {
      return 'secret-key'
    }

    return 'neutral'
  }

  allocateReplacement(raw: string, hintKey?: string): string {
    if (this.options.placeholderStyle === 'example') {
      if (this.options.exampleEmptyValue) {
        return ''
      }
      if (hintKey) {
        return `YOUR_${toEnvConstName(hintKey)}`
      }
      return 'YOUR_SECRET'
    }
    if (this.options.placeholderStyle === 'indexed') {
      let existing = this.secretToIndex.get(raw)
      if (!existing) {
        existing = `<SECRET_${this.nextSecretId++}>`
        this.secretToIndex.set(raw, existing)
      }
      return existing
    }
    return '<REDACTED>'
  }

  record(
    raw: string,
    reason: FindingReason,
    location: string,
    hintKey?: string
  ): string {
    const replacement = this.allocateReplacement(raw, hintKey)
    const maskedPreview = createMaskedPreview(raw)
    const mapKey = `${reason}::${location}::${replacement}::${maskedPreview}`
    const existing = this.findingsMap.get(mapKey)
    if (existing) {
      existing.count += 1
    } else {
      this.findingsMap.set(mapKey, {
        id: this.nextFindingId++,
        reason,
        location,
        maskedPreview,
        replacement: replacement === '' ? '(空値)' : replacement,
        count: 1,
      })
    }
    this.counts[reason] += 1
    this.totalMasked += 1
    return replacement
  }

  getSummary(): {
    findings: SanitizeFinding[]
    totalMasked: number
    countsByReason: Record<FindingReason, number>
  } {
    return {
      findings: Array.from(this.findingsMap.values()),
      totalMasked: this.totalMasked,
      countsByReason: { ...this.counts },
    }
  }
}

/**
 * 終端欠落・1行エスケープ・複数行を含むPEM秘密鍵を線形時間 O(n) で置換する
 */
export function replacePemBlocks(
  text: string,
  tracker: FindingTracker,
  location: string,
  hintKey?: string
): string {
  const BEGIN_PREFIX = '-----BEGIN '
  let cursor = 0
  let out = ''

  while (cursor < text.length) {
    const idx = text.indexOf(BEGIN_PREFIX, cursor)
    if (idx === -1) {
      out += text.slice(cursor)
      break
    }

    const headerSearchEnd = Math.min(text.length, idx + 80)
    const headerEnd = text.indexOf('-----', idx + BEGIN_PREFIX.length)
    if (headerEnd === -1 || headerEnd > headerSearchEnd) {
      out += text.slice(cursor, idx + BEGIN_PREFIX.length)
      cursor = idx + BEGIN_PREFIX.length
      continue
    }

    const label = text.slice(idx + BEGIN_PREFIX.length, headerEnd)
    if (!PEM_LABELS.has(label)) {
      out += text.slice(cursor, headerEnd + 5)
      cursor = headerEnd + 5
      continue
    }

    out += text.slice(cursor, idx)
    const bodyStart = headerEnd + 5
    const endMarker = `-----END ${label}-----`
    const nextBegin = text.indexOf(BEGIN_PREFIX, bodyStart)
    const endIdx = text.indexOf(endMarker, bodyStart)

    let blockEnd = -1
    if (
      endIdx !== -1 &&
      endIdx - idx <= MAX_PEM_BLOCK_LEN &&
      (nextBegin === -1 || endIdx < nextBegin)
    ) {
      blockEnd = endIdx + endMarker.length
    } else {
      // 終端が途切れた不完全PEM（ログ切り詰め等）を線形走査で安全終端まで隔離
      const limit = Math.min(
        text.length,
        idx + MAX_PEM_BLOCK_LEN,
        nextBegin !== -1 ? nextBegin : text.length
      )
      const isEscapedSingleLine =
        text.slice(bodyStart, Math.min(limit, bodyStart + 64)).includes('\\n') &&
        !text.slice(bodyStart, Math.min(limit, bodyStart + 64)).includes('\n')

      let pos = bodyStart
      if (isEscapedSingleLine) {
        while (pos < limit) {
          const ch = text[pos]
          if (ch === '"' || ch === "'" || ch === '\n' || ch === '\r') {
            break
          }
          pos += 1
        }
      } else {
        while (pos < limit) {
          const ch = text[pos]
          if (ch === '"' || ch === "'") break
          if (
            ch === '\n' &&
            pos + 1 < limit &&
            (text[pos + 1] === '\n' || text[pos + 1] === '\r')
          ) {
            break
          }
          pos += 1
        }
      }
      blockEnd = Math.max(bodyStart, pos)
    }

    const rawPem = text.slice(idx, blockEnd)
    const rep = tracker.record(
      rawPem,
      'pem-key',
      location,
      hintKey || 'PRIVATE_KEY'
    )
    out += rep
    cursor = blockEnd
  }

  return out
}

function isHostnamePortBeforeSlash(segment: string): boolean {
  return /^[A-Za-z0-9.-]+:\d+$/.test(segment)
}

function looksLikeHostAuthorityTail(tail: string): boolean {
  return /^(?:[A-Za-z0-9._-]+|\[[0-9a-fA-F:]+\])(?::\d+)?(?:\/|$|\?|#)/.test(
    tail
  )
}

export function maskConnectionUrls(
  text: string,
  tracker: FindingTracker,
  location: string,
  hintKey?: string
): string {
  URL_SCHEME_RE.lastIndex = 0
  return text.replace(
    URL_SCHEME_RE,
    (fullMatch, scheme: string, rest: string) => {
      const queryIdx = rest.search(/[?#]/)
      const preQuery = queryIdx >= 0 ? rest.slice(0, queryIdx) : rest
      const querySuffix = queryIdx >= 0 ? rest.slice(queryIdx) : ''

      const firstSlash = preQuery.indexOf('/')
      const firstAt = preQuery.indexOf('@')
      if (firstAt === -1) return fullMatch

      const beforeFirstSlash =
        firstSlash >= 0 ? preQuery.slice(0, firstSlash) : preQuery
      const hasAtBeforeSlash =
        firstAt < (firstSlash >= 0 ? firstSlash : preQuery.length)
      const hasColonBeforeSlash =
        beforeFirstSlash.includes(':') &&
        !isHostnamePortBeforeSlash(beforeFirstSlash)

      if (!hasAtBeforeSlash && !hasColonBeforeSlash) {
        return fullMatch
      }

      const lastAt = preQuery.lastIndexOf('@')
      if (lastAt <= 0) return fullMatch

      const userinfo = preQuery.slice(0, lastAt)
      const hostAndPath = preQuery.slice(lastAt + 1)
      if (!looksLikeHostAuthorityTail(hostAndPath)) {
        return fullMatch
      }

      const colonIdx = userinfo.indexOf(':')
      if (colonIdx >= 0) {
        const user = userinfo.slice(0, colonIdx)
        const pass = userinfo.slice(colonIdx + 1)
        if (!pass || isAlreadyPlaceholder(pass) || isTemplateReferenceOnly(pass)) {
          return fullMatch
        }
        const rep = tracker.record(
          pass,
          'connection-url',
          location,
          hintKey ? `${hintKey}_PASSWORD` : 'DB_PASSWORD'
        )
        return `${scheme}${user}:${rep}@${hostAndPath}${querySuffix}`
      }

      if (isAlreadyPlaceholder(userinfo) || isTemplateReferenceOnly(userinfo)) {
        return fullMatch
      }
      const rep = tracker.record(
        userinfo,
        'connection-url',
        location,
        hintKey ? `${hintKey}_TOKEN` : 'URL_TOKEN'
      )
      return `${scheme}${rep}@${hostAndPath}${querySuffix}`
    }
  )
}

export function maskHttpHeadersAndCurl(
  text: string,
  tracker: FindingTracker,
  location: string,
  hintKey?: string
): string {
  let out = text

  AUTH_HEADER_RE.lastIndex = 0
  out = out.replace(
    AUTH_HEADER_RE,
    (full, headerName: string, scheme: string, secretVal: string) => {
      const trimmed = secretVal.trim()
      if (
        !trimmed ||
        isAlreadyPlaceholder(trimmed) ||
        isTemplateReferenceOnly(trimmed)
      ) {
        return full
      }
      const rep = tracker.record(
        trimmed,
        'http-header',
        location,
        hintKey || headerName
      )
      return `${headerName}: ${scheme} ${rep}`
    }
  )

  SIMPLE_HEADER_RE.lastIndex = 0
  out = out.replace(
    SIMPLE_HEADER_RE,
    (full, headerName: string, secretVal: string) => {
      const trimmed = secretVal.trim()
      if (
        !trimmed ||
        isAlreadyPlaceholder(trimmed) ||
        isTemplateReferenceOnly(trimmed)
      ) {
        return full
      }
      const rep = tracker.record(
        trimmed,
        'http-header',
        location,
        hintKey || headerName
      )
      return `${headerName}: ${rep}`
    }
  )

  COOKIE_HEADER_RE.lastIndex = 0
  out = out.replace(
    COOKIE_HEADER_RE,
    (_full, headerName: string, cookieBody: string) => {
      const maskedParts = cookieBody.split(';').map((part) => {
        const eqIdx = part.indexOf('=')
        if (eqIdx < 0) return part
        const rawKey = part.slice(0, eqIdx)
        const keyTrimmed = rawKey.trim().toLowerCase()
        const rawVal = part.slice(eqIdx + 1)
        const valTrimmed = rawVal.trim()
        if (
          COOKIE_ATTRIBUTES.has(keyTrimmed) ||
          !valTrimmed ||
          isAlreadyPlaceholder(valTrimmed) ||
          isTemplateReferenceOnly(valTrimmed)
        ) {
          return part
        }
        const rep = tracker.record(
          valTrimmed,
          'http-header',
          location,
          rawKey.trim() || 'COOKIE'
        )
        return `${rawKey}=${rep}`
      })
      return `${headerName}: ${maskedParts.join(';')}`
    }
  )

  if (MYSQL_CLI_RE.test(out)) {
    // mysql の `-u` はユーザー名なので残し、`-p<値>` / `--password=<値>` のパスワードだけを隠す
    MYSQL_PASSWORD_RE.lastIndex = 0
    return out.replace(
      MYSQL_PASSWORD_RE,
      (
        full,
        lead: string,
        flag: string,
        dqVal: string | undefined,
        sqVal: string | undefined,
        bareVal: string | undefined
      ) => {
        const quote = dqVal !== undefined ? '"' : sqVal !== undefined ? "'" : ''
        const val = dqVal ?? sqVal ?? bareVal ?? ''
        if (!val || isAlreadyPlaceholder(val) || isTemplateReferenceOnly(val)) {
          return full
        }
        const rep = tracker.record(val, 'secret-key', location, 'MYSQL_PASSWORD')
        return `${lead}${flag}${quote}${rep}${quote}`
      }
    )
  }

  CURL_USER_RE.lastIndex = 0
  out = out.replace(
    CURL_USER_RE,
    (
      full,
      lead: string,
      flag: string,
      sep: string,
      dqVal: string | undefined,
      sqVal: string | undefined,
      bareVal: string | undefined
    ) => {
      const quote = dqVal !== undefined ? '"' : sqVal !== undefined ? "'" : ''
      const val = dqVal ?? sqVal ?? bareVal ?? ''
      if (!val || isAlreadyPlaceholder(val) || isTemplateReferenceOnly(val)) {
        return full
      }
      const colonIdx = val.indexOf(':')
      if (colonIdx >= 0) {
        const user = val.slice(0, colonIdx)
        const pass = val.slice(colonIdx + 1)
        if (!pass || isAlreadyPlaceholder(pass) || isTemplateReferenceOnly(pass)) {
          return full
        }
        const rep = tracker.record(pass, 'http-header', location, 'CURL_PASSWORD')
        return `${lead}${flag}${sep}${quote}${user}:${rep}${quote}`
      }
      const rep = tracker.record(val, 'http-header', location, 'CURL_AUTH')
      return `${lead}${flag}${sep}${quote}${rep}${quote}`
    }
  )

  return out
}

export function maskQuerySecrets(
  text: string,
  tracker: FindingTracker,
  location: string
): string {
  QUERY_PARAM_RE.lastIndex = 0
  return text.replace(
    QUERY_PARAM_RE,
    (full, prefix: string, paramName: string, paramValue: string) => {
      if (!SENSITIVE_QUERY_PARAMS.has(paramName.toLowerCase())) {
        return full
      }
      if (
        !paramValue ||
        isAlreadyPlaceholder(paramValue) ||
        isTemplateReferenceOnly(paramValue)
      ) {
        return full
      }
      const rep = tracker.record(paramValue, 'query-secret', location, paramName)
      return `${prefix}${paramName}=${rep}`
    }
  )
}

export function shannonEntropy(value: string): number {
  const counts = new Map<string, number>()
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let entropy = 0
  for (const c of counts.values()) {
    const p = c / value.length
    entropy -= p * Math.log2(p)
  }
  return entropy
}

export function isLikelyBenignHighEntropy(token: string): boolean {
  if (/^(?:pk_live_|pk_test_)/.test(token)) return true
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      token
    )
  ) {
    return true
  }
  if (/^[0-9a-f]{32,128}$/i.test(token)) return true
  if (/^\d{4}-\d{2}-\d{2}/.test(token)) return true
  if (/^sha(?:256|384|512)[-_:]?[0-9a-f]+$/i.test(token)) return true
  if (/^(?:https?|localhost|production|development)/i.test(token)) return true
  return false
}

export function countCharClasses(token: string): number {
  let classes = 0
  if (/[a-z]/.test(token)) classes += 1
  if (/[A-Z]/.test(token)) classes += 1
  if (/\d/.test(token)) classes += 1
  if (/[_+/=-]/.test(token)) classes += 1
  return classes
}

export function isPrecededByUrlUserinfoContext(
  text: string,
  matchStart: number
): boolean {
  const lineStart = text.lastIndexOf('\n', matchStart - 1) + 1
  const prefix = text.slice(lineStart, matchStart)
  return /:\/\/(?:[^\s/]*:)?$/.test(prefix)
}

export function sanitizeStringValue(
  text: string,
  tracker: FindingTracker,
  options: SanitizeOptions,
  location: string,
  hintKey?: string
): string {
  if (!text || isAlreadyPlaceholder(text) || isTemplateReferenceOnly(text)) {
    return text
  }

  let out = replacePemBlocks(text, tracker, location, hintKey)
  out = maskConnectionUrls(out, tracker, location, hintKey)
  out = maskHttpHeadersAndCurl(out, tracker, location, hintKey)
  out = maskQuerySecrets(out, tracker, location)

  HIGH_CONFIDENCE_TOKEN_RE.lastIndex = 0
  out = out.replace(HIGH_CONFIDENCE_TOKEN_RE, (matched) => {
    return tracker.record(matched, 'secret-token', location, hintKey)
  })

  if (options.maskEmails) {
    EMAIL_RE.lastIndex = 0
    out = out.replace(
      EMAIL_RE,
      (matched, offset: number, fullStr: string) => {
        if (isPrecededByUrlUserinfoContext(fullStr, offset)) {
          return matched
        }
        return tracker.record(matched, 'email', location, hintKey || 'EMAIL')
      }
    )
  }

  if (options.maskIpv4) {
    IPV4_RE.lastIndex = 0
    out = out.replace(IPV4_RE, (matched) => {
      if (
        matched === '127.0.0.1' ||
        matched === '0.0.0.0' ||
        matched === '255.255.255.255'
      ) {
        return matched
      }
      return tracker.record(matched, 'ipv4', location, hintKey || 'IP_ADDR')
    })
  }

  if (options.maskHighEntropy) {
    HIGH_ENTROPY_CANDIDATE_RE.lastIndex = 0
    out = out.replace(
      HIGH_ENTROPY_CANDIDATE_RE,
      (matched, _g, offset: number, fullStr: string) => {
        if (matched.startsWith('YOUR_') || isAlreadyPlaceholder(matched)) {
          return matched
        }
        if (offset > 0 && fullStr[offset - 1] === '<') {
          return matched
        }
        if (isLikelyBenignHighEntropy(matched)) {
          return matched
        }
        if (countCharClasses(matched) < 3) {
          return matched
        }
        if (shannonEntropy(matched) < 4.2) {
          return matched
        }
        return tracker.record(matched, 'high-entropy', location, hintKey)
      }
    )
  }

  return out
}

export function shouldMaskWholeValueAsSecret(
  valueStr: string,
  keyKind: 'ignore' | 'custom-key' | 'secret-key' | 'public' | 'neutral',
  tracker: FindingTracker,
  options: SanitizeOptions,
  location: string,
  hintKey: string
): { handled: boolean; result: string } {
  const trimmed = valueStr.trim()
  if (
    !trimmed ||
    isAlreadyPlaceholder(trimmed) ||
    isTemplateReferenceOnly(trimmed)
  ) {
    return { handled: true, result: valueStr }
  }

  if (keyKind === 'ignore') {
    return { handled: true, result: valueStr }
  }

  if (keyKind === 'custom-key' || keyKind === 'secret-key') {
    // 接続URLやK8s/PEM等の構造を保った方がデバッグに有用な場合は部分マスクを優先
    URL_SCHEME_RE.lastIndex = 0
    if (URL_SCHEME_RE.test(trimmed)) {
      const before = tracker.getSummary().totalMasked
      const maskedUrl = sanitizeStringValue(
        valueStr,
        tracker,
        options,
        location,
        hintKey
      )
      if (tracker.getSummary().totalMasked > before) {
        return { handled: true, result: maskedUrl }
      }
    }

    if (trimmed.includes('-----BEGIN ')) {
      const before = tracker.getSummary().totalMasked
      const maskedPem = replacePemBlocks(valueStr, tracker, location, hintKey)
      if (tracker.getSummary().totalMasked > before) {
        return { handled: true, result: maskedPem }
      }
    }

    const reason: FindingReason =
      keyKind === 'custom-key' ? 'custom-key' : 'secret-key'
    const rep = tracker.record(trimmed, reason, location, hintKey)
    return { handled: true, result: rep }
  }

  return { handled: false, result: valueStr }
}

/**
 * `Map`（YAML `mapAsMap: true` の出力）や配列・プリミティブを安全に通常JS構造へ変換（プロトタイプ汚染ゼロ）
 */
export function mapTreeToSafeObject(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) {
    throw new Error(`データ変換深度が上限（${MAX_DEPTH}階層）を超えました。`)
  }
  if (value instanceof Map) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of value.entries()) {
      safeSetProperty(out, String(k), mapTreeToSafeObject(v, depth + 1))
    }
    return out
  }
  if (Array.isArray(value)) {
    return value.map((item) => mapTreeToSafeObject(item, depth + 1))
  }
  if (value !== null && typeof value === 'object') {
    const rec = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const k of getSafeOwnKeys(rec)) {
      safeSetProperty(
        out,
        k,
        mapTreeToSafeObject(getSafeOwnProp(rec, k), depth + 1)
      )
    }
    return out
  }
  return value
}
