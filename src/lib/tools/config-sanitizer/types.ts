export type InputFormat = 'auto' | 'env' | 'json' | 'yaml' | 'log'
export type DetectedFormat = 'env' | 'json' | 'jsonl' | 'yaml' | 'log'
export type OutputFormat = 'same' | 'env' | 'json' | 'yaml'
export type PlaceholderStyle = 'redacted' | 'example' | 'indexed'
export type SampleKind = 'env' | 'yaml' | 'json' | 'log'

export type FindingReason =
  | 'pem-key'
  | 'k8s-secret'
  | 'env-pair'
  | 'connection-url'
  | 'http-header'
  | 'query-secret'
  | 'secret-token'
  | 'secret-key'
  | 'custom-key'
  | 'high-entropy'
  | 'email'
  | 'ipv4'

export interface SanitizeOptions {
  inputFormat: InputFormat
  outputFormat: OutputFormat
  placeholderStyle: PlaceholderStyle
  exampleEmptyValue: boolean
  maskEmails: boolean
  maskIpv4: boolean
  maskHighEntropy: boolean
  protectPublicKeys: boolean
  customSecretKeys: string[]
  ignoreKeys: string[]
}

export const DEFAULT_SANITIZE_OPTIONS: SanitizeOptions = {
  inputFormat: 'auto',
  outputFormat: 'same',
  placeholderStyle: 'redacted',
  exampleEmptyValue: false,
  maskEmails: true,
  maskIpv4: false,
  maskHighEntropy: true,
  protectPublicKeys: true,
  customSecretKeys: [],
  ignoreKeys: [],
}

/**
 * 肩越し覗き見防止のため、生のシークレット文字列（original）は型・結果に一切保持しない。
 */
export interface SanitizeFinding {
  id: number
  reason: FindingReason
  location: string
  maskedPreview: string
  replacement: string
  count: number
}

export interface SanitizeResult {
  output: string
  detectedFormat: DetectedFormat
  effectiveOutputFormat: DetectedFormat
  usedJsoncFallback: boolean
  findings: SanitizeFinding[]
  totalMasked: number
  countsByReason: Record<FindingReason, number>
  error: string | null
  warning: string | null
  canConvert: boolean
}

export const MAX_INPUT_BYTES = 2 * 1024 * 1024 // 2 MB
export const MAX_INPUT_LINES = 50_000
export const MAX_OUTPUT_BYTES = 5 * 1024 * 1024 // 5 MB
export const MAX_DEPTH = 64
export const MAX_NODES = 50_000
export const MAX_YAML_DOCS = 50
export const MAX_YAML_ALIASES = 50
export const MAX_PEM_BLOCK_LEN = 32_768

export const REASON_LABELS: Record<FindingReason, string> = {
  'pem-key': '秘密鍵 (PEM)',
  'k8s-secret': 'K8s Secret',
  'env-pair': '配列Key-Value',
  'connection-url': 'URL資格情報',
  'http-header': 'HTTP認証/Cookie',
  'query-secret': 'URLクエリ秘匿値',
  'secret-token': 'API/クラウドトークン',
  'secret-key': '秘匿キー名',
  'custom-key': 'カスタム秘匿キー',
  'high-entropy': '高エントロピー文字列',
  email: 'メールアドレス',
  ipv4: 'IPv4アドレス',
}

export const SAMPLES: Record<
  SampleKind,
  { label: string; filename: string; content: string }
> = {
  env: {
    label: '.env（本番設定・PEM・変数参照）',
    filename: '.env.production',
    content: `# 本番環境設定サンプル（すべて架空の検証データです）
NODE_ENV=production
PORT=8080
LOG_LEVEL=info
NEXT_PUBLIC_APP_URL=https://app.example.com
NEXT_PUBLIC_STRIPE_KEY=pk_live_sample_public_key_2026

export API_KEY=demo_api_key_sample_99112233
DB_PASS="p@ss#word123" # クォート内の#は維持しコメントは保持
DATABASE_URL=postgres://appuser:p@ss:w/rd@db.internal:5432/appdb
REDIS_URL=redis://:redis_sample_pw_99@cache.internal:6379/0
TEMPLATE_DSN=postgres://\${DB_USER}:\${DB_PASS}@\${DB_HOST}:5432/app
JWT_SECRET=sample_jwt_signing_secret_value_2026
SLACK_WEBHOOK_URL=https://hooks.example.com/services/T00000/B00000/sample
PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkqhkiG9w0SAMPLEKEYDATA0000111122223333\\n-----END PRIVATE KEY-----"
`,
  },
  yaml: {
    label: 'YAML（K8s マルチドキュメント＋Secret）',
    filename: 'k8s-deployment.yaml',
    content: `# Kubernetes Deployment + Secret マルチドキュメント例
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api-server
  namespace: production
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: web
          env:
            - name: NODE_ENV
              value: production
            - name: PORT
              value: "8080"
            - name: DB_PASSWORD
              value: k8s_demo_db_password_2026
---
apiVersion: v1
kind: Secret
metadata:
  name: api-runtime-secrets
  annotations:
    kubectl.kubernetes.io/last-applied-configuration: '{"apiVersion":"v1","kind":"Secret","data":{"token":"c2FtcGxlX2s4c190b2tlbl8yMDI2"}}'
type: Opaque
data:
  app.conf: YXBpX2tleT1kZW1vX3NlY3JldF92YWx1ZV8yMDI2Cg==
stringData:
  tls.key: |
    -----BEGIN RSA PRIVATE KEY-----
    MIIEowIBAAKCAQEAsampleDemoKeyMaterialOnly000011112222
    -----END RSA PRIVATE KEY-----
`,
  },
  json: {
    label: 'JSON（設定・K8s env配列）',
    filename: 'appsettings.json',
    content: `{
  "app": {
    "env": "production",
    "port": 3000,
    "region": "ap-northeast-1",
    "timeoutMs": 5000
  },
  "stripe": {
    "publishableKey": "pk_live_sample_public_key_2026",
    "webhookSecret": "sample_webhook_signing_secret_98765"
  },
  "database": {
    "url": "postgresql://svc_user:s3cr3t@10.0.2.15:5432/orders?sslmode=require",
    "password": "json_db_password_2026"
  },
  "env": [
    { "name": "REDIS_PASSWORD", "value": "json_redis_secret_2026" },
    { "name": "LOG_LEVEL", "value": "warn" }
  ]
}`,
  },
  log: {
    label: 'ログ（JSONL＋HTTPヘッダ＋curl＋URL）',
    filename: 'incident-error.log',
    content: `{"ts":"2026-11-22T10:00:01Z","level":"info","requestId":"550e8400-e29b-41d4-a716-446655440000","commit":"a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2","authorization":"Bearer sample_bearer_access_token_2026"}
{"ts":"2026-11-22T10:00:02Z","level":"error","message":"Upstream call failed","url":"https://api.example.com/v1/export?api_key=demo_query_key_9988&X-Amz-Signature=abcdef0123456789fedcba","dbPassword":"log_inline_password_2026"}
2026-11-22T10:00:03Z WARN proxy-authorization: Basic dXNlcjpzYW1wbGVfcGFzc3dvcmQ=
2026-11-22T10:00:04Z DEBUG cookie: session_id=demo_session_cookie_val_7788; Path=/; HttpOnly; Secure
2026-11-22T10:00:05Z ERROR exec failed: curl -u deploy_bot:curl_demo_pw_123 https://registry.example.com/v2/
`,
  },
}

export function createEmptyCounts(): Record<FindingReason, number> {
  return {
    'pem-key': 0,
    'k8s-secret': 0,
    'env-pair': 0,
    'connection-url': 0,
    'http-header': 0,
    'query-secret': 0,
    'secret-token': 0,
    'secret-key': 0,
    'custom-key': 0,
    'high-entropy': 0,
    email: 0,
    ipv4: 0,
  }
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

export function validateRawInput(text: string): string | null {
  if (text.includes('\u0000')) {
    return 'NULバイトを含むバイナリファイルは処理できません。UTF-8テキストファイル（.env / .json / .yaml / .log）を指定してください。'
  }
  const bytes = utf8ByteLength(text)
  if (bytes > MAX_INPUT_BYTES) {
    return `入力サイズが上限（2MB）を超えています（現在 ${(bytes / (1024 * 1024)).toFixed(2)} MB）。分割して処理してください。`
  }
  let lineCount = 1
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      lineCount += 1
      if (lineCount > MAX_INPUT_LINES) {
        return `入力行数が上限（${MAX_INPUT_LINES.toLocaleString()}行）を超えています。分割して処理してください。`
      }
    }
  }
  return null
}

export function createMaskedPreview(raw: string): string {
  const singleLine = raw.replace(/[\r\n\t]+/g, ' ').trim()
  if (singleLine.length <= 8) {
    return '••••••••'
  }
  if (singleLine.length <= 16) {
    return `${singleLine.slice(0, 2)}••••••`
  }
  return `${singleLine.slice(0, 3)}••••••${singleLine.slice(-2)}`
}

export function isAlreadyPlaceholder(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (/^<(?:REDACTED|SECRET_\d+)>$/.test(trimmed)) return true
  if (/^YOUR_[A-Z0-9_]+$/.test(trimmed)) return true
  return false
}

export function isTemplateReferenceOnly(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (
    /^(?:\$\{[A-Za-z_][A-Za-z0-9_:-]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\{\{\s*[A-Za-z0-9_.-]+\s*\}\})$/.test(
      trimmed
    )
  ) {
    return true
  }
  if (!trimmed.includes('${') && !trimmed.includes('{{')) return false
  const stripped = trimmed
    .replace(/\$\{[A-Za-z_][A-Za-z0-9_.:-]*\}/g, '')
    .replace(/\{\{\s*[A-Za-z0-9_.-]+\s*\}\}/g, '')
  // テンプレート除去後にプロトコル/区切り/ホスト/ポート以外の英数字が残らなければ変数合成テンプレート
  return (
    /^[a-zA-Z+.-]*:\/\/[:/@\d._-]*[a-zA-Z0-9._:-]*(?:\/[a-zA-Z0-9._/-]*)?(?:\?[A-Za-z0-9_=&.-]*)?$/.test(
      stripped
    ) || /^[:/@,._\s-]*$/.test(stripped)
  )
}

export function buildSanitizedFilename(
  originalName: string | null,
  outputFormat: DetectedFormat
): string {
  const extMap: Record<DetectedFormat, string> = {
    env: 'env',
    json: 'json',
    jsonl: 'jsonl',
    yaml: 'yaml',
    log: 'log',
  }
  const ext = extMap[outputFormat]
  const rawBase = (originalName || 'config').split(/[/\\]/).pop() || 'config'
  const stripped = rawBase
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '')
    .replace(/\.[^/.]+$/, '')
    .replace(/^\.+/, '')
    .trim()
  const safeBase = stripped ? stripped.slice(0, 64) : 'config'
  if (outputFormat === 'env') {
    return `sanitized-${safeBase}.env`
  }
  return `sanitized-${safeBase}.${ext}`
}
