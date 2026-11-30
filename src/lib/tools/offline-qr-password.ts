import { encode } from 'uqr'

export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H'
export type QrQuietZone = 0 | 2 | 4
export type QrInputMode = 'wifi' | 'url-text'
export type WifiAuthType = 'WPA' | 'SAE' | 'WEP' | 'nopass'

export interface WifiConfig {
  ssid: string
  password: string
  authType: WifiAuthType
  hidden: boolean
}

export interface QrWarning {
  id: string
  severity: 'error' | 'warning' | 'info'
  message: string
}

export type QrErrorCode =
  | 'EMPTY'
  | 'BLOCKED_SCHEME'
  | 'WIFI_SSID_REQUIRED'
  | 'WIFI_PASSWORD_REQUIRED'
  | 'CAPACITY_EXCEEDED'

export type QrGenerationResult =
  | {
      ok: true
      payload: string
      utf8ByteLength: number
      maxCapacityBytes: number
      version: number
      moduleCount: number
      viewBoxSize: number
      quietZone: QrQuietZone
      ecc: QrErrorCorrection
      maskPattern: number
      matrix: boolean[][]
      pathData: string
      densityLevel: 'optimal' | 'moderate' | 'dense'
      warnings: QrWarning[]
    }
  | {
      ok: false
      errorCode: QrErrorCode
      message: string
      payload: string
      utf8ByteLength: number
      maxCapacityBytes: number
      warnings: QrWarning[]
    }

export type PasswordGeneratorMode = 'random' | 'grouped' | 'passphrase'
export type WordSeparator = '-' | '.' | '_' | ' '

export interface PasswordGeneratorOptions {
  mode: PasswordGeneratorMode
  length: number
  includeUppercase: boolean
  includeLowercase: boolean
  includeDigits: boolean
  includeSymbols: boolean
  customSymbols: string
  excludeAmbiguous: boolean
  groupCount: number
  groupSize: number
  wordCount: number
  wordSeparator: WordSeparator
  capitalizeWords: boolean
  appendDigits: boolean
}

export type NistComplianceStatus =
  | 'empty'
  | 'ineligible'
  | 'mfa-acceptable'
  | 'single-factor-ready'

export type PasswordStrengthLevel = 0 | 1 | 2 | 3 | 4

export interface PasswordWeaknessFinding {
  code: string
  severity: 'critical' | 'warning' | 'good'
  message: string
}

export interface PasswordStrengthReport {
  codePointLength: number
  utf8ByteLength: number
  poolSize: number
  rawEntropyBits: number
  effectiveEntropyBits: number
  level: PasswordStrengthLevel
  label: '未入力' | '危険' | '弱い' | 'やや弱い' | '強い' | '非常に強い'
  crackTimeDisplay: string
  nistStatus: NistComplianceStatus
  nistSummary: string
  hasUppercase: boolean
  hasLowercase: boolean
  hasDigits: boolean
  hasSymbols: boolean
  hasNonAscii: boolean
  findings: PasswordWeaknessFinding[]
}

/** ISO/IEC 18004 Version 40 Byteモード最大容量（bytes） */
export const QR_MAX_BYTE_CAPACITY: Record<QrErrorCorrection, number> = {
  L: 2953,
  M: 2331,
  Q: 1663,
  H: 1273,
}

export const DEFAULT_CUSTOM_SYMBOLS = '!@#$%^&*_-+=?'
const AMBIGUOUS_CHARS_SET = new Set(['0', 'O', 'o', '1', 'l', 'I', '|'])

const UPPERCASE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LOWERCASE_CHARS = 'abcdefghijklmnopqrstuvwxyz'
const DIGIT_CHARS = '0123456789'

const NUMERIC_ONLY_RE = /^\d+$/
const ALPHANUMERIC_QR_RE = /^[A-Z0-9 $%*+./:-]+$/
const DANGEROUS_SCHEME_RE =
  /^[\u0000-\u0020\u200B-\u200D\uFEFF]*(javascript|data|vbscript|file|blob)\s*:/i
const URL_EMBEDDED_CREDENTIALS_RE = /^https?:\/\/[^/\s:@]+:[^/\s@]+@/i
const INVISIBLE_CONTROL_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/
const HEX_ONLY_RE = /^[0-9a-fA-F]+$/

export const SAMPLE_WIFI_CONFIG: WifiConfig = {
  ssid: 'Temoto_Guest_5G',
  password: 'Guest:9mK4-p7X2-w8N3',
  authType: 'WPA',
  hidden: false,
}

export const SAMPLE_URL_TEXT =
  'https://temotobox.com/about/#zero-input-transmission'

export const SAMPLE_WEAK_PASSWORD = 'P@ssw0rd2026!'

export const DEFAULT_PASSWORD_OPTIONS: PasswordGeneratorOptions = {
  mode: 'random',
  length: 18,
  includeUppercase: true,
  includeLowercase: true,
  includeDigits: true,
  includeSymbols: true,
  customSymbols: DEFAULT_CUSTOM_SYMBOLS,
  excludeAmbiguous: true,
  groupCount: 4,
  groupSize: 4,
  wordCount: 5,
  wordSeparator: '-',
  capitalizeWords: false,
  appendDigits: true,
}

/**
 * パスフレーズ生成用の厳選512英単語リスト（1語 = 9.0 bits、5語+2桁数字で約51.6 bits、6語+2桁数字で約60.6 bits）
 * すべて小文字英字・ユニーク・COMMON_WEAK_DICTIONARY との重複ゼロを単体テストで保証
 */
export const PASSPHRASE_WORDLIST: readonly string[] = [
  'acorn', 'actor', 'admirer', 'agenda', 'airship', 'album', 'alcove', 'almond',
  'alpine', 'amber', 'amulet', 'anchor', 'angle', 'anklet', 'antenna', 'anvil',
  'apogee', 'apple', 'apricot', 'apron', 'aquifer', 'arcade', 'arch', 'archer',
  'arctic', 'arena', 'argon', 'armada', 'armor', 'aroma', 'arrow', 'artist',
  'ascent', 'aspen', 'aster', 'astute', 'atlas', 'atrium', 'attic', 'aurora',
  'author', 'autumn', 'avenue', 'aviator', 'avocado', 'awning', 'axis', 'azalea',
  'azure', 'badger', 'bagel', 'bakery', 'balance', 'balcony', 'ballad', 'balloon',
  'balsam', 'bamboo', 'banana', 'banjo', 'banner', 'banyan', 'barley', 'barrel',
  'basalt', 'basil', 'basin', 'basket', 'bassoon', 'bastion', 'battery', 'bazaar',
  'beacon', 'beaker', 'beaver', 'bedrock', 'beehive', 'beetle', 'belfry', 'bellows',
  'bench', 'berry', 'beryl', 'bicycle', 'billow', 'binder', 'biopsy', 'birch',
  'biscuit', 'bison', 'bistro', 'bitumen', 'blade', 'blanket', 'blazer', 'blizzard',
  'blossom', 'bobcat', 'bolster', 'bonfire', 'bonsai', 'booklet', 'border', 'botany',
  'boulder', 'bouquet', 'boxwood', 'bracket', 'braid', 'bramble', 'branch', 'brass',
  'breeze', 'brewery', 'brick', 'bridge', 'bridle', 'brigade', 'brisket', 'bristle',
  'brocade', 'bronze', 'brooch', 'brook', 'broom', 'browser', 'brush', 'bubble',
  'bucket', 'buckle', 'budget', 'buffalo', 'bugle', 'builder', 'bulb', 'bullion',
  'bumble', 'bundle', 'bunker', 'buoy', 'bureau', 'burrow', 'bushel', 'butter',
  'button', 'cabana', 'cabin', 'cabinet', 'cable', 'cacao', 'cactus', 'cadence',
  'cairn', 'calico', 'caliper', 'calm', 'camel', 'cameo', 'camera', 'camp',
  'campus', 'canal', 'canary', 'candle', 'canopy', 'canteen', 'canvas', 'canyon',
  'cape', 'capitol', 'capsule', 'captain', 'carafe', 'caravan', 'carbon', 'cardigan',
  'cargo', 'caribou', 'carol', 'carpet', 'carrot', 'carton', 'carving', 'cascade',
  'cashew', 'casing', 'cask', 'castle', 'catalog', 'catamaran', 'catcher', 'cavern',
  'cedar', 'ceiling', 'celery', 'cellar', 'cello', 'cement', 'censer', 'census',
  'center', 'ceramic', 'cereal', 'chalet', 'chalice', 'chalk', 'chamber', 'chamois',
  'channel', 'chapel', 'chapter', 'chariot', 'charter', 'chassis', 'cheddar', 'cheetah',
  'cherry', 'chess', 'chestnut', 'chevron', 'chimney', 'chisel', 'chorus', 'chrome',
  'chronicle', 'cider', 'cinder', 'cinema', 'cipher', 'circle', 'circuit', 'citadel',
  'citron', 'citrus', 'civic', 'claim', 'clamor', 'clarinet', 'clasp', 'classic',
  'clay', 'clearing', 'cleaver', 'cleft', 'climate', 'clinic', 'clipper', 'cloak',
  'clock', 'cloister', 'closet', 'cloud', 'clover', 'cluster', 'coach', 'coast',
  'cobalt', 'cobble', 'cocoon', 'codex', 'coffee', 'coil', 'collar', 'collie',
  'colony', 'column', 'comet', 'comfort', 'command', 'compass', 'concert', 'condor',
  'conduit', 'conifer', 'console', 'contour', 'convoy', 'copper', 'coral', 'cordial',
  'cornea', 'corner', 'cornet', 'corona', 'corral', 'corsair', 'cortex', 'cosmos',
  'cottage', 'cotton', 'cougar', 'council', 'counter', 'courier', 'courtyard', 'cove',
  'cradle', 'craft', 'crane', 'crater', 'crayon', 'creek', 'crescent', 'crest',
  'crevice', 'cricket', 'crimson', 'crisp', 'crocus', 'cruiser', 'crumb', 'crystal',
  'cubicle', 'cucumber', 'culvert', 'cumin', 'cupola', 'curator', 'curlew', 'current',
  'curtain', 'cushion', 'custom', 'cutlass', 'cutlery', 'cyclone', 'cylinder', 'cymbal',
  'cypress', 'dagger', 'dahlia', 'dairy', 'daisy', 'damask', 'dancer', 'dandelion',
  'dapper', 'dart', 'dawn', 'daybreak', 'deacon', 'decade', 'decibel', 'deck',
  'decor', 'decoy', 'decree', 'delta', 'deluge', 'denim', 'depot', 'depth',
  'derby', 'derrick', 'desert', 'design', 'desktop', 'dessert', 'detour', 'device',
  'dewdrop', 'diagram', 'dial', 'diamond', 'diary', 'diesel', 'digit', 'dill',
  'dimple', 'diner', 'dinghy', 'diorama', 'diploma', 'dipper', 'direct', 'discus',
  'dish', 'disk', 'dispatch', 'display', 'distant', 'district', 'diver', 'divide',
  'dock', 'doctor', 'document', 'dolphin', 'domain', 'dome', 'domino', 'donkey',
  'doorway', 'dormer', 'dossier', 'doublet', 'dove', 'dowry', 'draft', 'drapery',
  'drawer', 'dredge', 'dress', 'drift', 'drill', 'driver', 'drizzle', 'droplet',
  'drum', 'dryad', 'duchess', 'duckling', 'duct', 'duet', 'dugout', 'dulcimer',
  'dune', 'duplex', 'dusk', 'duster', 'dynamo', 'eagle', 'earl', 'earth',
  'easel', 'ebony', 'echo', 'eclipse', 'eddy', 'edifice', 'edition', 'editor',
  'egret', 'eider', 'elbow', 'elder', 'element', 'elk', 'ellipse', 'elm',
  'ember', 'emblem', 'emerald', 'emery', 'empire', 'enamel', 'enclave', 'encore',
  'endive', 'energy', 'engine', 'enigma', 'ensign', 'entry', 'envoy', 'enzyme',
  'epic', 'epoch', 'equator', 'equinox', 'era', 'ermine', 'errand', 'escalator',
  'escarp', 'escort', 'estuary', 'etching', 'ethanol', 'eucalyptus', 'evening', 'evergreen',
  'excerpt', 'exhibit', 'exodus', 'expanse', 'expert', 'express', 'extract', 'eyepiece',
  'fable', 'fabric', 'facade', 'facet', 'factor', 'factory', 'falcon', 'fanfare',
  'farmland', 'fathom', 'faucet', 'fauna', 'feather', 'feature', 'fedora', 'feline',
  'feldspar', 'fennel', 'fern', 'ferret', 'ferry', 'festival', 'fiber', 'fiddle',
  'field', 'fiesta', 'figment', 'figure', 'filament', 'filigree', 'filter', 'finale',
] as const

const COMMON_WEAK_DICTIONARY = [
  'password',
  'passphrase',
  'qwerty',
  'qwertyuiop',
  'asdfgh',
  'asdfghjkl',
  'zxcvbn',
  'admin',
  'administrator',
  'root',
  'welcome',
  'letmein',
  'monkey',
  'dragon',
  'master',
  'superman',
  'batman',
  'iloveyou',
  'trustno1',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'soccer',
  'shadow',
  'mustang',
  'michael',
  'charlie',
  'donald',
  'whatever',
  'freedom',
  'secret',
  'private',
  'security',
  'changeme',
  'default',
  'system',
  'server',
  'database',
  'postgres',
  'company',
  'office',
  'guest',
  'visitor',
  'wifi',
  'wireless',
  'network',
  'router',
  'internet',
  'staging',
  'develop',
  'production',
  'sample',
  'example',
  'testing',
  'service',
  'support',
  'manager',
  'account',
  'member',
  'sakura',
  'himitsu',
  'yamada',
  'tanaka',
  'suzuki',
  'takahashi',
  'watanabe',
  'tokyo',
  'osaka',
  'nagoya',
  'fukuoka',
  'sapporo',
  'nippon',
  'japan',
  'kaisha',
  'shachou',
  'eigyou',
  'soumu',
  'keiri',
  'taro',
  'hanako',
  'arigato',
  'kawaii',
  'pokemon',
  'doraemon',
]

const KEYBOARD_ROWS = [
  '1234567890-=',
  '!@#$%^&*()_+',
  'qwertyuiop[]\\',
  'asdfghjkl;\'',
  'zxcvbnm,./',
  '1qaz2wsx3edc4rfv',
]

const utf8Encoder = new TextEncoder()

export function getUtf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).length
}

export function getCodePointLength(text: string): number {
  return Array.from(text).length
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * ZXing / Wi-Fi Alliance 互換の1パスエスケープ（\, ;, ,, :, " をエスケープ。二重エスケープを防止）
 */
export function escapeWifiField(value: string): string {
  return value.replace(/[\\;,":]/g, (ch) => `\\${ch}`)
}

/**
 * Wi-Fi QRペイロード構築と IEEE 802.11 規格適合バリデーション
 */
export function buildWifiQrPayload(config: WifiConfig): {
  ok: boolean
  errorCode?: 'WIFI_SSID_REQUIRED' | 'WIFI_PASSWORD_REQUIRED'
  errorMessage?: string
  payload: string
  warnings: QrWarning[]
} {
  const warnings: QrWarning[] = []
  const ssid = config.ssid
  const password = config.password
  const authType = config.authType

  if (ssid.length === 0) {
    return {
      ok: false,
      errorCode: 'WIFI_SSID_REQUIRED',
      errorMessage: 'ネットワーク名（SSID）を入力してください。',
      payload: '',
      warnings,
    }
  }

  const ssidBytes = getUtf8ByteLength(ssid)
  if (ssidBytes > 32) {
    warnings.push({
      id: 'ssid-bytes-over-32',
      severity: 'error',
      message: `SSIDがIEEE 802.11規格の上限（UTF-8で32バイト）を超えています（現在 ${ssidBytes} バイト）。一般的なWi-Fiルーターに設定できない可能性があります。`,
    })
  } else if (/[^\x20-\x7e]/.test(ssid)) {
    warnings.push({
      id: 'ssid-non-ascii',
      severity: 'info',
      message:
        'SSIDに日本語等のマルチバイト文字が含まれています。一部の古い端末やIoT機器では文字化けする場合があります。',
    })
  }

  if (/^\s|\s$/.test(ssid)) {
    warnings.push({
      id: 'ssid-edge-space',
      severity: 'warning',
      message:
        'SSIDの先頭または末尾に空白が含まれています。意図しないスペース混入でないかご確認ください。',
    })
  }

  if (ssid.length >= 4 && HEX_ONLY_RE.test(ssid) && ssid.length % 2 === 0) {
    warnings.push({
      id: 'ssid-hex-ambiguity',
      severity: 'info',
      message:
        'SSIDが16進数文字（0-9, A-F）のみで構成されています。一部のAndroid端末で16進バイト列と誤認される場合はハイフンや別文字を含める運用が安全です。',
    })
  }

  if (authType !== 'nopass') {
    if (password.length === 0) {
      return {
        ok: false,
        errorCode: 'WIFI_PASSWORD_REQUIRED',
        errorMessage:
          'Wi-Fiパスワードを入力するか、「安全なPWを自動生成」を押してください（暗号化なしの場合は方式を「なし」に変更）。',
        payload: '',
        warnings,
      }
    }

    if (authType === 'WPA' || authType === 'SAE') {
      const isRaw64HexKey = password.length === 64 && HEX_ONLY_RE.test(password)
      if (!isRaw64HexKey) {
        if (password.length < 8 || password.length > 63) {
          warnings.push({
            id: 'wpa-length-invalid',
            severity: 'error',
            message: `WPA2/WPA3パーソナルのパスフレーズ規格は8〜63文字です（現在 ${password.length} 文字）。ルーターやスマホ側で接続エラーになります。`,
          })
        }
        if (/[^\x20-\x7e]/.test(password)) {
          warnings.push({
            id: 'wpa-non-ascii',
            severity: 'error',
            message:
              'パスワードに全角文字または制御文字が含まれています。WPA2/WPA3規格では半角印字可能ASCII文字（英数字・半角記号）のみ使用可能です。',
          })
        }
      }
    }

    if (authType === 'WEP') {
      warnings.push({
        id: 'wep-deprecated',
        severity: 'warning',
        message:
          'WEP方式は暗号強度が脆弱で短時間で解読される危険があります。ルーター側でWPA2/WPA3への変更を強く推奨します。',
      })
    }
  } else {
    warnings.push({
      id: 'nopass-unencrypted',
      severity: 'warning',
      message:
        '暗号化なし（オープンWi-Fi）が選択されています。通信内容が傍受されるリスクがあるため、機密通信には使用しないでください。',
    })
  }

  const escapedSsid = escapeWifiField(ssid)
  const parts = [`WIFI:T:${authType};`, `S:${escapedSsid};`]
  if (authType !== 'nopass') {
    parts.push(`P:${escapeWifiField(password)};`)
  }
  if (config.hidden) {
    parts.push('H:true;')
  }
  parts.push(';')

  return {
    ok: true,
    payload: parts.join(''),
    warnings,
  }
}

/**
 * URL・テキスト入力の悪性スキーム・認証情報埋め込み・不可視文字検査
 */
export function inspectUrlOrTextPayload(rawText: string): {
  blocked: boolean
  blockedScheme?: string
  warnings: QrWarning[]
} {
  const warnings: QrWarning[] = []
  const schemeMatch = rawText.match(DANGEROUS_SCHEME_RE)
  if (schemeMatch) {
    return {
      blocked: true,
      blockedScheme: schemeMatch[1].toLowerCase(),
      warnings: [
        {
          id: 'dangerous-scheme',
          severity: 'error',
          message: `危険なスキーム（${schemeMatch[1].toLowerCase()}:）が検出されたため、XSS・フィッシング防止のためQRコード生成をブロックしました。`,
        },
      ],
    }
  }

  if (URL_EMBEDDED_CREDENTIALS_RE.test(rawText.trim())) {
    warnings.push({
      id: 'url-basic-auth',
      severity: 'warning',
      message:
        'URL内に認証情報（user:password@）が平文で含まれています。QRコードを読み取った全員にパスワードが露出するためご注意ください。',
    })
  }

  if (INVISIBLE_CONTROL_RE.test(rawText)) {
    warnings.push({
      id: 'invisible-control-char',
      severity: 'warning',
      message:
        'ゼロ幅スペース等の不可視制御文字が含まれています。読み取り後にURLリンク切れを起こす原因になります。',
    })
  }

  return {
    blocked: false,
    warnings,
  }
}

/**
 * 2次元QRマトリクスを行方向ランレングス結合した単一SVG path d属性へ変換（サブピクセル白筋防止）
 */
export function matrixToSvgPath(
  matrix: boolean[][],
  quietZone: number
): string {
  const segments: string[] = []
  const rows = matrix.length
  for (let r = 0; r < rows; r++) {
    const row = matrix[r]
    const cols = row.length
    let c = 0
    while (c < cols) {
      if (!row[c]) {
        c++
        continue
      }
      let run = 1
      while (c + run < cols && row[c + run]) {
        run++
      }
      const x = c + quietZone
      const y = r + quietZone
      segments.push(`M${x} ${y}h${run}v1h-${run}Z`)
      c += run
    }
  }
  return segments.join('')
}

/**
 * メタデータ（SSID・パスワード・URL）を一切含めない純粋なベクターSVGファイルを生成
 */
export function buildStandaloneQrSvg(
  matrix: boolean[][],
  quietZone: QrQuietZone = 4,
  pixelPerModule = 12
): string {
  const moduleCount = matrix.length
  const viewBoxSize = moduleCount + quietZone * 2
  const pixelSize = viewBoxSize * pixelPerModule
  const pathData = matrixToSvgPath(matrix, quietZone)

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" shape-rendering="crispEdges">`,
    `<rect width="${viewBoxSize}" height="${viewBoxSize}" fill="#ffffff"/>`,
    `<path d="${pathData}" fill="#000000"/>`,
    '</svg>',
  ].join('')
}

export interface GenerateQrOptions {
  ecc?: QrErrorCorrection
  quietZone?: QrQuietZone
  presetWarnings?: QrWarning[]
  allowDangerousSchemes?: boolean
}

/**
 * UTF-8マルチバイト安全・容量超過クラッシュゼロのQRマトリクス生成
 */
export function generateQrCode(
  payload: string,
  options: GenerateQrOptions = {}
): QrGenerationResult {
  const ecc: QrErrorCorrection = options.ecc ?? 'M'
  const quietZone: QrQuietZone = options.quietZone ?? 4
  const maxCapacityBytes = QR_MAX_BYTE_CAPACITY[ecc]
  const warnings: QrWarning[] = [...(options.presetWarnings ?? [])]

  if (payload.length === 0) {
    return {
      ok: false,
      errorCode: 'EMPTY',
      message: 'QRコード化するテキストまたは接続情報を入力してください。',
      payload: '',
      utf8ByteLength: 0,
      maxCapacityBytes,
      warnings,
    }
  }

  if (!options.allowDangerousSchemes) {
    const safety = inspectUrlOrTextPayload(payload)
    if (safety.blocked) {
      return {
        ok: false,
        errorCode: 'BLOCKED_SCHEME',
        message: safety.warnings[0].message,
        payload,
        utf8ByteLength: getUtf8ByteLength(payload),
        maxCapacityBytes,
        warnings: [...warnings, ...safety.warnings],
      }
    }
    for (const w of safety.warnings) {
      if (!warnings.some((existing) => existing.id === w.id)) {
        warnings.push(w)
      }
    }
  }

  const utf8Bytes = utf8Encoder.encode(payload)
  const utf8ByteLength = utf8Bytes.length

  const isCompactModeCandidate =
    NUMERIC_ONLY_RE.test(payload) || ALPHANUMERIC_QR_RE.test(payload)

  if (!isCompactModeCandidate && utf8ByteLength > maxCapacityBytes) {
    return {
      ok: false,
      errorCode: 'CAPACITY_EXCEEDED',
      message: `データ量（${utf8ByteLength.toLocaleString()} バイト）が誤り訂正レベル ${ecc} のQRコード最大容量（${maxCapacityBytes.toLocaleString()} バイト）を超えています。文字数を減らすか、詳細設定で誤り訂正レベルを下げてください。`,
      payload,
      utf8ByteLength,
      maxCapacityBytes,
      warnings,
    }
  }

  try {
    // 数字・大文字英数字のみの場合はuqrの最適セグメント圧縮を活用し、
    // それ以外（小文字URL・日本語・サロゲートペア含む）は厳密なUTF-8バイト配列を渡してencodeURI例外を防ぐ
    const encodeInput: string | number[] = isCompactModeCandidate
      ? payload
      : Array.from(utf8Bytes)

    const encoded = encode(encodeInput, {
      ecc,
      border: 0,
      boostEcc: false,
    })

    const matrix = encoded.data
    const moduleCount = encoded.size
    const viewBoxSize = moduleCount + quietZone * 2
    const pathData = matrixToSvgPath(matrix, quietZone)

    if (quietZone === 0) {
      warnings.push({
        id: 'zero-quiet-zone',
        severity: 'warning',
        message:
          '周囲の余白（Quiet Zone）が 0 セルに設定されています。背景色や枠線と隣接するとカメラが認識できなくなるため、通常は 4 セルを推奨します。',
      })
    }

    let densityLevel: 'optimal' | 'moderate' | 'dense' = 'optimal'
    if (encoded.version >= 20) {
      densityLevel = 'dense'
      warnings.push({
        id: 'high-density-qr',
        severity: 'warning',
        message: `QRバージョンが V${encoded.version}（${moduleCount}×${moduleCount} セル）と高密度です。小さく印刷するとカメラのピントが合いにくいため、大きめのサイズで出力してください。`,
      })
    } else if (encoded.version >= 11) {
      densityLevel = 'moderate'
    }

    return {
      ok: true,
      payload,
      utf8ByteLength,
      maxCapacityBytes,
      version: encoded.version,
      moduleCount,
      viewBoxSize,
      quietZone,
      ecc,
      maskPattern: encoded.maskPattern,
      matrix,
      pathData,
      densityLevel,
      warnings,
    }
  } catch {
    return {
      ok: false,
      errorCode: 'CAPACITY_EXCEEDED',
      message: `入力データがQRコード（誤り訂正レベル ${ecc}）の格納上限を超えています。テキストを短くするか誤り訂正レベルを L または M に変更してください。`,
      payload,
      utf8ByteLength,
      maxCapacityBytes,
      warnings,
    }
  }
}

export function generateWifiQrCode(
  config: WifiConfig,
  options: { ecc?: QrErrorCorrection; quietZone?: QrQuietZone } = {}
): QrGenerationResult {
  const built = buildWifiQrPayload(config)
  if (!built.ok) {
    const ecc = options.ecc ?? 'M'
    return {
      ok: false,
      errorCode: built.errorCode ?? 'WIFI_SSID_REQUIRED',
      message: built.errorMessage ?? 'Wi-Fi設定を確認してください。',
      payload: '',
      utf8ByteLength: 0,
      maxCapacityBytes: QR_MAX_BYTE_CAPACITY[ecc],
      warnings: built.warnings,
    }
  }

  return generateQrCode(built.payload, {
    ecc: options.ecc ?? 'M',
    quietZone: options.quietZone ?? 4,
    presetWarnings: built.warnings,
    allowDangerousSchemes: true,
  })
}

export type RandomUint32Source = (buffer: Uint32Array) => Uint32Array

function defaultRandomSource(buffer: Uint32Array): Uint32Array {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('Secure Web Crypto API (crypto.getRandomValues) is unavailable.')
  }
  return globalThis.crypto.getRandomValues(buffer)
}

/**
 * 棄却サンプリング（Rejection Sampling）によりモジュロバイアスを完全排除した [0, max) 一様乱数
 */
export function randomIntUnbiased(
  max: number,
  randomSource: RandomUint32Source = defaultRandomSource
): number {
  if (!Number.isInteger(max) || max <= 0 || max > 0x100000000) {
    throw new RangeError(`max must be an integer in [1, 2^32], got ${max}`)
  }
  if (max === 1) return 0

  const limit = Math.floor(0x100000000 / max) * max
  const buf = new Uint32Array(1)
  while (true) {
    randomSource(buf)
    const value = buf[0]
    if (value < limit) {
      return value % max
    }
  }
}

function shuffleInPlace<T>(
  items: T[],
  randomSource: RandomUint32Source = defaultRandomSource
): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomIntUnbiased(i + 1, randomSource)
    const tmp = items[i]
    items[i] = items[j]
    items[j] = tmp
  }
  return items
}

function filterAmbiguous(chars: string, excludeAmbiguous: boolean): string {
  const unique = Array.from(new Set(Array.from(chars)))
  const filtered = excludeAmbiguous
    ? unique.filter((ch) => !AMBIGUOUS_CHARS_SET.has(ch))
    : unique
  return filtered.join('')
}

/**
 * CSPRNGを用いた安全なパスワード／区切りキー／パスフレーズ生成
 */
export function generateSecurePassword(
  partialOptions: Partial<PasswordGeneratorOptions> = {},
  randomSource: RandomUint32Source = defaultRandomSource
): string {
  const opts: PasswordGeneratorOptions = {
    ...DEFAULT_PASSWORD_OPTIONS,
    ...partialOptions,
  }

  if (opts.mode === 'grouped') {
    const groupCount = Math.min(8, Math.max(3, Math.trunc(opts.groupCount || 4)))
    const groupSize = Math.min(6, Math.max(3, Math.trunc(opts.groupSize || 4)))
    const totalLen = groupCount * groupSize
    const upperPool = filterAmbiguous(UPPERCASE_CHARS, true)
    const lowerPool = filterAmbiguous(LOWERCASE_CHARS, true)
    const digitPool = filterAmbiguous(DIGIT_CHARS, true)
    const pool = upperPool + lowerPool + digitPool
    const flatChars: string[] = []
    for (const s of [upperPool, lowerPool, digitPool]) {
      if (flatChars.length < totalLen) {
        flatChars.push(s[randomIntUnbiased(s.length, randomSource)])
      }
    }
    while (flatChars.length < totalLen) {
      flatChars.push(pool[randomIntUnbiased(pool.length, randomSource)])
    }
    shuffleInPlace(flatChars, randomSource)
    const groups: string[] = []
    for (let g = 0; g < groupCount; g++) {
      groups.push(flatChars.slice(g * groupSize, (g + 1) * groupSize).join(''))
    }
    return groups.join('-')
  }

  if (opts.mode === 'passphrase') {
    const wordCount = Math.min(8, Math.max(4, Math.trunc(opts.wordCount || 4)))
    const words: string[] = []
    for (let i = 0; i < wordCount; i++) {
      let w =
        PASSPHRASE_WORDLIST[
          randomIntUnbiased(PASSPHRASE_WORDLIST.length, randomSource)
        ]
      if (opts.capitalizeWords && w.length > 0) {
        w = w[0].toUpperCase() + w.slice(1)
      }
      words.push(w)
    }
    let phrase = words.join(opts.wordSeparator)
    if (opts.appendDigits) {
      const num = 10 + randomIntUnbiased(90, randomSource)
      phrase += `${opts.wordSeparator}${num}`
    }
    return phrase
  }

  // mode === 'random'
  const length = Math.min(64, Math.max(8, Math.trunc(opts.length || 18)))
  const sets: string[] = []

  if (opts.includeUppercase) {
    const s = filterAmbiguous(UPPERCASE_CHARS, opts.excludeAmbiguous)
    if (s) sets.push(s)
  }
  if (opts.includeLowercase) {
    const s = filterAmbiguous(LOWERCASE_CHARS, opts.excludeAmbiguous)
    if (s) sets.push(s)
  }
  if (opts.includeDigits) {
    const s = filterAmbiguous(DIGIT_CHARS, opts.excludeAmbiguous)
    if (s) sets.push(s)
  }
  if (opts.includeSymbols) {
    const rawSymbols = (opts.customSymbols || DEFAULT_CUSTOM_SYMBOLS).replace(
      /[\s\u0000-\u001F\u007F]/g,
      ''
    )
    const s = filterAmbiguous(rawSymbols, opts.excludeAmbiguous)
    if (s) sets.push(s)
  }

  if (sets.length === 0) {
    sets.push(filterAmbiguous(LOWERCASE_CHARS + DIGIT_CHARS, opts.excludeAmbiguous))
  }

  const combinedPool = Array.from(new Set(Array.from(sets.join(''))))
  const chars: string[] = []

  // 選択された各文字種から最低1文字を保証
  for (const s of sets) {
    if (chars.length < length) {
      chars.push(s[randomIntUnbiased(s.length, randomSource)])
    }
  }

  while (chars.length < length) {
    chars.push(
      combinedPool[randomIntUnbiased(combinedPool.length, randomSource)]
    )
  }

  shuffleInPlace(chars, randomSource)
  return chars.join('')
}

export function generatePasswordBatch(
  count = 5,
  options: Partial<PasswordGeneratorOptions> = {},
  randomSource: RandomUint32Source = defaultRandomSource
): string[] {
  const safeCount = Math.min(10, Math.max(1, Math.trunc(count)))
  const out: string[] = []
  for (let i = 0; i < safeCount; i++) {
    out.push(generateSecurePassword(options, randomSource))
  }
  return out
}

function normalizeLeet(input: string, oneAsL = false): string {
  const map: Record<string, string> = {
    '@': 'a',
    '4': 'a',
    '0': 'o',
    '1': oneAsL ? 'l' : 'i',
    '!': 'i',
    '3': 'e',
    $: 's',
    '5': 's',
    '7': 't',
    '+': 't',
    '8': 'b',
    '9': 'g',
  }
  return Array.from(input.toLowerCase())
    .map((ch) => map[ch] ?? ch)
    .join('')
}

function formatCrackTime(entropyBits: number): string {
  if (entropyBits <= 0) return '即時'
  // オフライン高速GPUクラスタ 10^10 (100億) 回/秒での平均探索回数 2^(bits - 1)
  const guessesPerSecond = 1e10
  const seconds = Math.pow(2, Math.max(0, entropyBits - 1)) / guessesPerSecond

  if (seconds < 0.001) return '1ミリ秒未満（瞬時）'
  if (seconds < 1) return '1秒未満'
  if (seconds < 60) return `約 ${Math.max(1, Math.round(seconds))} 秒`
  const minutes = seconds / 60
  if (minutes < 60) return `約 ${Math.round(minutes)} 分`
  const hours = minutes / 60
  if (hours < 24) return `約 ${Math.round(hours)} 時間`
  const days = hours / 24
  if (days < 365) return `約 ${Math.round(days)} 日`
  const years = days / 365.25
  if (years < 1000) return `約 ${Math.round(years).toLocaleString()} 年`
  if (years < 1e6) return `約 ${Math.round(years / 1000).toLocaleString()} 千年`
  if (years < 1e8) return `約 ${Math.round(years / 1e4).toLocaleString()} 万年`
  return '1億年以上'
}

function extractContextTokens(hints: string[]): string[] {
  const tokens = new Set<string>()
  for (const raw of hints) {
    if (!raw) continue
    const lower = raw.toLowerCase()
    for (const part of lower.split(/[^a-z0-9]+/)) {
      if (
        part.length >= 3 &&
        part !== 'https' &&
        part !== 'http' &&
        part !== 'www' &&
        part !== 'com' &&
        part !== 'net' &&
        part !== 'org'
      ) {
        tokens.add(part)
      }
    }
  }
  return Array.from(tokens)
}

/**
 * ローカル実質エントロピー・弱点パターン減点・NIST SP 800-63B-4 適合度診断
 * （外部API通信ゼロ・メモリ完結）
 */
export function analyzePasswordStrength(
  password: string,
  contextHints: string[] = []
): PasswordStrengthReport {
  const codePoints = Array.from(password)
  const codePointLength = codePoints.length
  const utf8ByteLength = getUtf8ByteLength(password)

  if (codePointLength === 0) {
    return {
      codePointLength: 0,
      utf8ByteLength: 0,
      poolSize: 0,
      rawEntropyBits: 0,
      effectiveEntropyBits: 0,
      level: 0,
      label: '未入力',
      crackTimeDisplay: '—',
      nistStatus: 'empty',
      nistSummary: 'パスワードを入力または自動生成すると、強度とNIST基準適合度を診断します。',
      hasUppercase: false,
      hasLowercase: false,
      hasDigits: false,
      hasSymbols: false,
      hasNonAscii: false,
      findings: [],
    }
  }

  let hasUppercase = false
  let hasLowercase = false
  let hasDigits = false
  let hasSymbols = false
  let hasSpace = false
  let hasNonAscii = false

  for (const ch of codePoints) {
    const cp = ch.codePointAt(0) ?? 0
    if (cp >= 0x41 && cp <= 0x5a) hasUppercase = true
    else if (cp >= 0x61 && cp <= 0x7a) hasLowercase = true
    else if (cp >= 0x30 && cp <= 0x39) hasDigits = true
    else if (cp === 0x20) hasSpace = true
    else if (cp >= 0x21 && cp <= 0x7e) hasSymbols = true
    else if (cp > 0x7f) hasNonAscii = true
  }

  let poolSize = 0
  if (hasLowercase) poolSize += 26
  if (hasUppercase) poolSize += 26
  if (hasDigits) poolSize += 10
  if (hasSymbols) poolSize += 32
  if (hasSpace) poolSize += 1
  if (hasNonAscii) poolSize += 100
  if (poolSize === 0) poolSize = 10

  const bitsPerChar = Math.log2(poolSize)
  const rawEntropyBits = Number((codePointLength * bitsPerChar).toFixed(1))

  // 文字インデックスごとの実効ビット係数（1.0 = フルエントロピー、パターン該当箇所は引き下げ）
  const charWeights = new Array<number>(codePointLength).fill(1.0)
  const findings: PasswordWeaknessFinding[] = []
  let flatBonusPenaltyBits = 0
  let hasCriticalDictionaryHit = false

  const asciiJoined = codePoints.join('')
  const lowerJoined = asciiJoined.toLowerCase()
  const leetI = normalizeLeet(asciiJoined, false)
  const leetL = normalizeLeet(asciiJoined, true)

  // 1. コンテキスト語（SSID・ホスト名等）の流用検査
  const contextTokens = extractContextTokens(contextHints)
  for (const token of contextTokens) {
    const idx = lowerJoined.indexOf(token)
    const leetIdx = idx >= 0 ? idx : leetI.indexOf(token)
    if (leetIdx >= 0 && leetIdx + token.length <= codePointLength) {
      hasCriticalDictionaryHit = true
      for (let k = leetIdx; k < leetIdx + token.length; k++) {
        charWeights[k] = Math.min(charWeights[k], 0.15)
      }
      findings.push({
        code: 'context-match',
        severity: 'critical',
        message: `SSIDやURLに含まれる文字列（"${token}"）が流用されています。接続先名称から即座に推測されるため変更してください。`,
      })
      break
    }
  }

  // 2. 頻出脆弱語・辞書語（Leet置換含む）検査
  const matchedWords = new Set<string>()
  const sortedDict = [...COMMON_WEAK_DICTIONARY].sort(
    (a, b) => b.length - a.length
  )
  for (const word of sortedDict) {
    if (word.length < 4) continue
    let pos = lowerJoined.indexOf(word)
    let isLeet = false
    if (pos < 0) {
      pos = leetI.indexOf(word)
      if (pos >= 0) isLeet = true
    }
    if (pos < 0) {
      pos = leetL.indexOf(word)
      if (pos >= 0) isLeet = true
    }
    if (pos >= 0 && pos + word.length <= codePointLength) {
      matchedWords.add(word)
      hasCriticalDictionaryHit = true
      const factor = isLeet ? 0.24 : 0.16
      for (let k = pos; k < pos + word.length; k++) {
        charWeights[k] = Math.min(charWeights[k], factor)
      }
    }
  }
  if (matchedWords.size > 0) {
    const preview = Array.from(matchedWords).slice(0, 2).join(', ')
    findings.push({
      code: 'dictionary-word',
      severity: 'critical',
      message: `漏洩辞書で狙われやすい頻出語（${preview} / 記号置換含む）が含まれています。記号や数字を足しても辞書攻撃で高速に突破されます。`,
    })
  }

  // 3. 同一文字連続（3文字以上: aaa, 1111）
  let hasRepeatChars = false
  for (let i = 0; i < codePointLength - 2; i++) {
    if (
      codePoints[i] === codePoints[i + 1] &&
      codePoints[i] === codePoints[i + 2]
    ) {
      hasRepeatChars = true
      charWeights[i + 1] = Math.min(charWeights[i + 1], 0.15)
      charWeights[i + 2] = Math.min(charWeights[i + 2], 0.1)
    }
  }

  // 周期反復（ababab, 123123）
  for (const period of [2, 3, 4]) {
    if (codePointLength >= period * 2) {
      const unit = asciiJoined.slice(0, period)
      const repeated = unit.repeat(Math.floor(codePointLength / period))
      if (asciiJoined.startsWith(repeated) && repeated.length >= 6) {
        hasRepeatChars = true
        for (let k = period; k < repeated.length; k++) {
          charWeights[k] = Math.min(charWeights[k], 0.15)
        }
      }
    }
  }
  if (hasRepeatChars) {
    findings.push({
      code: 'repeated-pattern',
      severity: 'warning',
      message: '同じ文字や短いフレーズの繰り返しパターンが含まれており、実質強度が低下しています。',
    })
  }

  // 4. 連番・アルファベット順（4文字以上: 1234, abcd, 9876）
  let hasSequential = false
  for (let i = 0; i <= codePointLength - 4; i++) {
    const c0 = lowerJoined.charCodeAt(i)
    const c1 = lowerJoined.charCodeAt(i + 1)
    const c2 = lowerJoined.charCodeAt(i + 2)
    const c3 = lowerJoined.charCodeAt(i + 3)
    const isAlnum =
      ((c0 >= 0x30 && c0 <= 0x39) || (c0 >= 0x61 && c0 <= 0x7a)) &&
      ((c3 >= 0x30 && c3 <= 0x39) || (c3 >= 0x61 && c3 <= 0x7a))
    if (isAlnum) {
      const d1 = c1 - c0
      if ((d1 === 1 || d1 === -1) && c2 - c1 === d1 && c3 - c2 === d1) {
        hasSequential = true
        for (let k = i + 1; k <= i + 3; k++) {
          charWeights[k] = Math.min(charWeights[k], 0.2)
        }
      }
    }
  }
  if (hasSequential) {
    findings.push({
      code: 'sequential-chars',
      severity: 'warning',
      message: '連続する英数字（1234 や abcd 等）が含まれています。',
    })
  }

  // 5. キーボード隣接配列ウォーク（4文字以上: qwerty, asdf, 1qaz）
  let hasKeyboardWalk = false
  for (const row of KEYBOARD_ROWS) {
    const rev = Array.from(row).reverse().join('')
    for (let i = 0; i <= lowerJoined.length - 4; i++) {
      const sub = lowerJoined.slice(i, i + 4)
      if (row.includes(sub) || rev.includes(sub)) {
        hasKeyboardWalk = true
        for (let k = i; k < i + 4; k++) {
          charWeights[k] = Math.min(charWeights[k], 0.22)
        }
      }
    }
  }
  if (hasKeyboardWalk) {
    findings.push({
      code: 'keyboard-walk',
      severity: 'warning',
      message: 'キーボード上の隣接キー配列（qwerty や asdf 等）が含まれています。',
    })
  }

  // 6. 西暦・日付パターン（1970〜2039）
  const yearMatch = asciiJoined.match(/(?:19[7-9]\d|20[0-3]\d)/)
  if (yearMatch && yearMatch.index !== undefined) {
    const idx = yearMatch.index
    for (let k = idx; k < idx + 4 && k < codePointLength; k++) {
      charWeights[k] = Math.min(charWeights[k], 0.28)
    }
    findings.push({
      code: 'year-pattern',
      severity: 'warning',
      message: `西暦パターン（${yearMatch[0]}）が含まれています。末尾の年号付加は攻撃者が最初に試す変形ルールです。`,
    })
  }

  // 英単語区切りパスフレーズ（例: 4語以上の英字単語のハイフン・ピリオド・スペース連結）の適切な評価
  // ※ k7m9-p4x2-w8n3-q5v6 のようなランダム英数字区切りキーは文字単位エントロピーを維持する
  const delimitedParts = asciiJoined.split(/[-._ ]+/).filter((p) => p.length >= 2)
  const alphaWordParts = delimitedParts.filter((p) =>
    /^(?:[a-z]{3,}|[A-Z][a-z]{2,})$/.test(p)
  )
  const mixedAlnumChunks = delimitedParts.filter(
    (p) => /[A-Za-z]/.test(p) && /\d/.test(p)
  )
  const looksLikeMultiWordPassphrase =
    alphaWordParts.length >= 4 &&
    mixedAlnumChunks.length === 0 &&
    codePointLength >= 18 &&
    !hasCriticalDictionaryHit

  let weightedChars = 0
  for (const w of charWeights) {
    weightedChars += w
  }

  let effectiveEntropyBits = weightedChars * bitsPerChar - flatBonusPenaltyBits
  if (looksLikeMultiWordPassphrase) {
    // ランダム英単語パスフレーズは文字単位フルランダム（26^L）よりは低いため、
    // 語彙選択エントロピー（約11 bits/語 ＋ 先頭大文字化・数字付加）と小さい方を採る
    const capBonus = hasUppercase && hasLowercase ? alphaWordParts.length : 0
    const digitBonus = hasDigits ? 6.5 : 0
    const wordBasedBits = alphaWordParts.length * 11.0 + capBonus + digitBonus
    effectiveEntropyBits = Math.min(effectiveEntropyBits, wordBasedBits)
  }

  if (codePointLength < 8) {
    effectiveEntropyBits = Math.min(effectiveEntropyBits, codePointLength * 3.2)
  }

  effectiveEntropyBits = Number(Math.max(1, effectiveEntropyBits).toFixed(1))

  // NIST SP 800-63B-4 判定
  let nistStatus: NistComplianceStatus
  let nistSummary: string
  if (codePointLength < 8) {
    nistStatus = 'ineligible'
    nistSummary = `NIST SP 800-63B-4 不適合（現在 ${codePointLength} 文字：MFA併用時でも最低8文字以上が必須です）`
    findings.unshift({
      code: 'too-short-under-8',
      severity: 'critical',
      message: '8文字未満のパスワードは現代のGPU総当たりで極めて短時間に解読されます。15文字以上を推奨します。',
    })
  } else if (codePointLength < 15) {
    nistStatus = 'mfa-acceptable'
    nistSummary = `MFA併用基準（8文字以上）適合 ／ 単体認証・共有Wi-Fi鍵には 15文字以上 を推奨（現在 ${codePointLength} 文字）`
  } else if (hasCriticalDictionaryHit) {
    nistStatus = 'mfa-acceptable'
    nistSummary = `15文字以上ですが、推測されやすい辞書語・名称が含まれるためNISTの推測困難性要件を満たしません`
  } else {
    nistStatus = 'single-factor-ready'
    nistSummary = `NIST SP 800-63B-4 単体認証推奨基準（15文字以上・推測困難）に適合しています（${codePointLength} 文字）`
  }

  let level: PasswordStrengthLevel
  let label: PasswordStrengthReport['label']
  if (codePointLength < 8 || effectiveEntropyBits < 28) {
    level = 0
    label = '危険'
  } else if (effectiveEntropyBits < 42) {
    level = 1
    label = '弱い'
  } else if (effectiveEntropyBits < 60) {
    level = 2
    label = 'やや弱い'
  } else if (effectiveEntropyBits < 80) {
    level = 3
    label = '強い'
  } else {
    level = 4
    label = '非常に強い'
  }

  if (findings.length === 0 && level >= 3) {
    findings.push({
      code: 'no-weak-patterns',
      severity: 'good',
      message:
        '辞書語・連番・キーボード配列・反復などの典型的な弱点パターンは検出されませんでした。',
    })
  }

  return {
    codePointLength,
    utf8ByteLength,
    poolSize,
    rawEntropyBits,
    effectiveEntropyBits,
    level,
    label,
    crackTimeDisplay: formatCrackTime(effectiveEntropyBits),
    nistStatus,
    nistSummary,
    hasUppercase,
    hasLowercase,
    hasDigits,
    hasSymbols,
    hasNonAscii,
    findings,
  }
}

/**
 * Slack・メール共有用のWi-Fi接続案内テキストを生成
 */
export function formatWifiShareText(config: WifiConfig): string {
  const lines = [
    '【Wi-Fi 接続のご案内】',
    `ネットワーク名 (SSID): ${config.ssid || '(未設定)'}`,
  ]
  if (config.authType === 'nopass') {
    lines.push('パスワード: 不要（暗号化なし）')
  } else {
    lines.push(`パスワード: ${config.password || '(未設定)'}`)
    lines.push(
      `暗号化方式: ${config.authType === 'SAE' ? 'WPA3 (SAE)' : config.authType === 'WPA' ? 'WPA2 / WPA3' : 'WEP'}`
    )
  }
  if (config.hidden) {
    lines.push('※ ステルスSSIDのため、手動接続時はSSIDを直接入力してください。')
  }
  return lines.join('\n')
}
