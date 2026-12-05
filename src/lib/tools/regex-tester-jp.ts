/**
 * 日本語実務向け 正規表現ビジュアルテスター (`regex-tester-jp`)
 * ブラウザDOM非依存の純粋TypeScriptロジック
 */

export const MAX_TEST_TEXT_LENGTH = 50_000
export const MAX_MATCH_COUNT = 1_000
export const MAX_HIGH_RISK_REDOS_TEXT_LENGTH = 20

export const SUPPORTED_REGEX_FLAGS = [
  {
    flag: 'g',
    label: 'g（全件一致）',
    description: '最初の1件だけでなく文字列内のすべての一致を検索',
  },
  {
    flag: 'i',
    label: 'i（大小無視）',
    description: '英字の大文字・小文字を区別しない',
  },
  {
    flag: 'm',
    label: 'm（複数行）',
    description: '^ と $ を行頭・行末にもマッチさせる',
  },
  {
    flag: 's',
    label: 's（dotAll）',
    description: 'ドット（.）を改行文字にもマッチさせる',
  },
  {
    flag: 'u',
    label: 'u（Unicode）',
    description: '\\p{...} プロパティやサロゲートペア漢字を正しく扱う',
  },
] as const

const ALL_VALID_JS_FLAGS = new Set(['d', 'g', 'i', 'm', 's', 'u', 'v', 'y'])

export type SafetySeverity = 'high' | 'medium' | 'info'

export interface RegexSafetyWarning {
  code:
    | 'nested-quantifier'
    | 'ambiguous-alternation'
    | 'overlapping-wildcard'
    | 'kanji-range-pitfall'
    | 'katakana-range-pitfall'
    | 'missing-unicode-flag'
    | 'conflicting-unicode-flags'
  severity: SafetySeverity
  title: string
  detail: string
}

export interface NumberCheckResult {
  kind: 'corporate' | 'invoice'
  validCheckDigit: boolean
  actualDigit: number
  expectedDigit: number | null
  summary: string
}

export interface RegexMatchItem {
  index: number
  matchText: string
  start: number
  end: number
  isZeroLength: boolean
  line: number
  column: number
  captures: (string | null)[]
  namedGroups: Record<string, string | null>
  numberCheck: NumberCheckResult | null
}

export interface HighlightSegment {
  type: 'text' | 'match' | 'zero-match'
  text: string
  matchIndex?: number
}

export interface CodeSnippets {
  javascript: string
  python: string
  spreadsheet: string
  pythonNotes: string[]
  spreadsheetNotes: string[]
}

export interface RegexPreset {
  id: string
  label: string
  category: 'business-id' | 'contact' | 'japanese-text' | 'date-security'
  pattern: string
  flags: string
  sampleText: string
  sampleReplacement: string
  note: string
}

export interface RegexEvalInput {
  pattern: string
  flags: string
  testText: string
  replacement?: string
  interpretEscapes?: boolean
}

export interface RegexEvalResult {
  isValid: boolean
  normalizedFlags: string
  errorMessage: string | null
  errorHint: string | null
  warnings: RegexSafetyWarning[]
  matches: RegexMatchItem[]
  totalMatchCount: number
  truncatedMatches: boolean
  truncatedInput: boolean
  omittedInputChars: number
  segments: HighlightSegment[]
  extractedLines: string
  replacementOutput: string
  replacementSkippedReason: string | null
  codeSnippets: CodeSnippets
}

export const JP_REGEX_PRESETS: RegexPreset[] = [
  {
    id: 'invoice-number',
    label: 'インボイス番号（T+13桁）',
    category: 'business-id',
    pattern: '(?<![A-Za-z0-9])T(?<digits>\\d{13})(?![A-Za-z0-9])',
    flags: 'g',
    sampleText: [
      '請求書A（形式検証例・国税庁番号）: T7000012050002（形式・検査数字一致）',
      '請求書B（先頭桁タイポ例）: T6000012050002（13桁だが法人検査数字は不一致）',
      'NG例: 小文字 t7000012050002 / 12桁 T700001205000 / 末尾英字 T7000012050002X',
    ].join('\n'),
    sampleReplacement: '登録番号:$<digits>',
    note: 'T＋13桁数字を抽出します。法人の場合は「T＋法人番号13桁」となるため参考として法人番号検査数字も自動検算します（※個人事業者の登録番号は別採番であり、実在性・有効性は国税庁公表サイトで照合してください）。',
  },
  {
    id: 'corporate-number',
    label: '法人番号（13桁＋検査数字検算）',
    category: 'business-id',
    pattern: '(?<![A-Za-z0-9])[1-9]\\d{12}(?![A-Za-z0-9])',
    flags: 'g',
    sampleText: [
      '国税庁: 7000012050002（検査用数字 7 で一致）',
      'デジタル庁: 8000012010038（検査用数字 8 で一致）',
      '転記ミス例: 5000012050002（13桁だが検査用数字不一致）',
      'NG例: 先頭0 0123456789012 / 末尾英字 7000012050002ABC',
    ].join('\n'),
    sampleReplacement: '$&',
    note: '法人番号の先頭1桁は基礎番号12桁から算出される検査用数字（1〜9、0は不使用）です。一致結果一覧でMOD 9算式による検算結果も同時確認できます（※実在確認は国税庁公表サイト要照合）。',
  },
  {
    id: 'jp-phone',
    label: '電話番号（固定・携帯・0120）',
    category: 'contact',
    pattern:
      '(?<!\\d)(?<prefix>0(?:[789]0|50|120|800|[1-9]\\d{0,3}))-(?<middle>\\d{2,4})-(?<last>\\d{3,4})(?!\\d)',
    flags: 'g',
    sampleText: [
      '携帯: 090-1234-5678 / IP電話: 050-0000-0123',
      '東京固定: 03-5555-0123 / 地方固定: 0123-45-6789',
      'フリーダイヤル: 0120-000-111 / 0800-000-1234',
      'ハイフンなし（非対象）: 09012345678 / 桁不足NG: 090-1-234',
    ].join('\n'),
    sampleReplacement: '$<prefix>-****-$<last>',
    note: '市外局番・携帯・IP電話・フリーダイヤルのハイフン付き候補抽出用です。置換タブで中間部の伏せ字化（$<prefix>-****-$<last>）も即確認できます（※厳密な10/11桁バリデーションにはハイフン除去後の桁数チェックを併用してください）。',
  },
  {
    id: 'postal-code',
    label: '郵便番号（〒・ハイフン対応）',
    category: 'contact',
    pattern: '(?<![\\d-])〒?(?<upper>\\d{3})-(?<lower>\\d{4})(?!\\d)',
    flags: 'g',
    sampleText: [
      '本社所在地例: 〒100-0001 東京都千代田区千代田1-1',
      '配送先例: 530-0001 大阪府大阪市北区梅田',
      'NG例: 旧3桁 100-89 / 連続数字内 99100-8978 / 電話の一部 0123-4567',
    ].join('\n'),
    sampleReplacement: '〒$<upper>-$<lower>',
    note: '「〒」の有無を問わず3桁-4桁の郵便番号を抽出し、左側境界チェックにより電話番号や注文番号の一部への誤一致を防ぎます。置換で「〒」付き表記へ統一できます。',
  },
  {
    id: 'katakana-full',
    label: '全角カタカナ行（ヴ・長音・中黒対応）',
    category: 'japanese-text',
    pattern: '^[ァ-ヶー・　 ]+$',
    flags: 'gm',
    sampleText: [
      'ヴァイオリン・サービス　タロウ',
      'カブシキガイシャ　テモトボックス',
      '半角ｶﾅ混入NG行',
      '漢字混入NG行（ヤマダ太郎）',
    ].join('\n'),
    sampleReplacement: '$&',
    note: '[ァ-ン] だけだと「ヴ（U+30F4）」「ヵ」「ヶ」および長音符「ー（U+30FC）」が漏れます。実務のフリガナ欄では [ァ-ヶー・　 ] の指定が安全です。',
  },
  {
    id: 'hiragana-only',
    label: 'ひらがな行（長音・空白対応）',
    category: 'japanese-text',
    pattern: '^[ぁ-んー　 ]+$',
    flags: 'gm',
    sampleText: [
      'やまだ　たろう',
      'とうきょうと　ちよだく',
      'カタカナ混入NG',
    ].join('\n'),
    sampleReplacement: '$&',
    note: 'ひらがな氏名ふりがな検証用。くり返し記号「ゝ」「ゞ」まで含める場合は [ぁ-ゞー　 ] を使用します。',
  },
  {
    id: 'kanji-unicode',
    label: '漢字抽出（々・〇・サロゲート対応）',
    category: 'japanese-text',
    pattern: '[\\p{Script=Han}々〇ヶ]+',
    flags: 'gu',
    sampleText:
      '佐々木様（東京都葛飾区・令和〇年・𠮷田商事・箇条書き3ヶ所）の契約書を確認しました。',
    sampleReplacement: '[$&]',
    note: '従来の [一-龠] では踊り字「々」、漢数字「〇」、サロゲートペア漢字「𠮷（つちよし）」が漏れます。uフラグ＋\\p{Script=Han} と補助記号の併用が確実です。',
  },
  {
    id: 'jp-date-wareki',
    label: '日付（西暦 ＆ 和暦 令和/平成/昭和）',
    category: 'date-security',
    pattern:
      '(?:(?<!\\d)(?<year>(?:19|20)\\d{2})[/-](?<month>0?[1-9]|1[0-2])[/-](?<day>0?[1-9]|[12]\\d|3[01])(?!\\d)|(?<era>令和|平成|昭和)(?<eraYear>元|0?[1-9]|[1-9]\\d)年(?<jpMonth>1[0-2]|0?[1-9])月(?<jpDay>3[01]|[12]\\d|0?[1-9])日)',
    flags: 'g',
    sampleText: [
      '発行日: 令和08年04月01日（初回締結: 令和元年5月1日）',
      '契約期間: 2026/04/01 〜 2027-03-31 / 設立日: 1995/05/12',
      'NG例: 令和0年1月1日 / 92026/04/015',
    ].join('\n'),
    sampleReplacement: '[$&]',
    note: '1900〜2099年の西暦（ハイフン・スラッシュ）と和暦（元年・ゼロ埋め表記含む）の両方を名前付きグループで抽出し、令和0年や前後数字結合への誤一致を防ぎます。',
  },
  {
    id: 'email-extract',
    label: 'メールアドレス抽出',
    category: 'contact',
    pattern: '(?<user>[a-zA-Z0-9._%+-]+)@(?<domain>[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})',
    flags: 'g',
    sampleText:
      '連絡先: support+billing@temotobox.example.co.jp, sales_01@example.jp（不正例: user@@invalid）',
    sampleReplacement: '***@$<domain>',
    note: 'ログや名簿テキストからメールアドレスのローカル部・ドメイン部を分離抽出し、ドメインのみ残す匿名化置換も行えます。',
  },
  {
    id: 'fullwidth-alnum',
    label: '全角英数字・全角記号の混入検出',
    category: 'japanese-text',
    pattern: '[！-～]+',
    flags: 'g',
    sampleText:
      '型番: ＡＢＣ－１２３４（正常半角: ABC-1234） / 金額: １２，８００円 / メール: ｉｎｆｏ＠ｅｘａｍｐｌｅ．ｃｏｍ',
    sampleReplacement: '【全角:$&】',
    note: 'Unicode の全角ASCII領域（U+FF01「！」〜U+FF5E「～」）に含まれる全角英数字・全角記号を一括で洗い出します。',
  },
]

export const DEFAULT_PRESET_ID = 'invoice-number'

/**
 * JS の /pattern/flags リテラル表記向けにバックスラッシュ走査で `/` と改行を安全にエスケープする。
 */
export function escapeJsRegexLiteral(pattern: string): string {
  if (pattern.length === 0) return '(?:)'
  return pattern
    .replace(/\\.|(\/)/g, (m, slash) => (slash ? '\\/' : m))
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
}

/**
 * 国税庁 法人番号（13桁）の検査用数字（先頭1桁）を算出する。
 * 算式: 9 - ((Σ_{n=1..12} Pn * Qn) mod 9)
 * Pn: 基礎番号12桁の最下位（右端）を1桁目とした n 桁目
 * Qn: n が奇数のとき 1、偶数のとき 2
 * 戻り値は常に 1〜9（0にはならない）。
 */
export function computeCorporateCheckDigit(base12Digits: string): number | null {
  if (!/^\d{12}$/.test(base12Digits)) return null
  let sum = 0
  for (let n = 1; n <= 12; n++) {
    const digit = Number(base12Digits[12 - n])
    const weight = n % 2 === 1 ? 1 : 2
    sum += digit * weight
  }
  return 9 - (sum % 9)
}

/**
 * マッチ文字列が13桁の法人番号またはT+13桁のインボイス登録番号に該当する場合、
 * 法人番号MOD 9検査用数字の参考検算結果を返す。
 */
export function inspectCorporateOrInvoiceNumber(
  rawMatch: string
): NumberCheckResult | null {
  const trimmed = rawMatch.trim()
  const invoiceHit = /^T(\d{13})$/.exec(trimmed)
  if (invoiceHit) {
    const digits = invoiceHit[1]
    const actualDigit = Number(digits[0])
    const expectedDigit = computeCorporateCheckDigit(digits.slice(1))
    if (actualDigit === 0 || expectedDigit === null) {
      return {
        kind: 'invoice',
        validCheckDigit: false,
        actualDigit,
        expectedDigit,
        summary:
          '法人番号としては先頭0不可（※個人事業者等の番号または入力誤りの可能性）',
      }
    }
    const valid = actualDigit === expectedDigit
    return {
      kind: 'invoice',
      validCheckDigit: valid,
      actualDigit,
      expectedDigit,
      summary: valid
        ? `法人番号の検査数字（${actualDigit}）と一致（※実在・有効性は国税庁公表サイト要照合）`
        : `法人番号の検査数字は不一致（期待値:${expectedDigit} / ※個人事業者の登録番号または転記ミスの可能性）`,
    }
  }

  if (/^\d{13}$/.test(trimmed)) {
    const actualDigit = Number(trimmed[0])
    const expectedDigit = computeCorporateCheckDigit(trimmed.slice(1))
    if (actualDigit === 0) {
      return {
        kind: 'corporate',
        validCheckDigit: false,
        actualDigit: 0,
        expectedDigit,
        summary: `法人番号の先頭桁に 0 は使用されません（基礎番号からの期待値:${expectedDigit ?? '-'}）`,
      }
    }
    const valid = expectedDigit !== null && actualDigit === expectedDigit
    return {
      kind: 'corporate',
      validCheckDigit: valid,
      actualDigit,
      expectedDigit,
      summary: valid
        ? `法人番号 検査数字OK（先頭桁 ${actualDigit} / ※実在・有効性は国税庁公表サイト要照合）`
        : `法人番号 検査数字NG（先頭桁 ${actualDigit} ≠ 期待値 ${expectedDigit ?? '-'}）`,
    }
  }

  return null
}

/**
 * 正規表現フラグ文字列を正規化する。
 */
export function normalizeRegexFlags(rawFlags: string): {
  flags: string
  hadConflictingUnicodeFlags: boolean
} {
  const seen = new Set<string>()
  for (const ch of String(rawFlags || '')) {
    if (ALL_VALID_JS_FLAGS.has(ch)) {
      seen.add(ch)
    }
  }
  let hadConflictingUnicodeFlags = false
  if (seen.has('u') && seen.has('v')) {
    hadConflictingUnicodeFlags = true
    seen.delete('u')
  }
  const ordered = ['d', 'g', 'i', 'm', 's', 'u', 'v', 'y']
    .filter((f) => seen.has(f))
    .join('')
  return { flags: ordered, hadConflictingUnicodeFlags }
}

/**
 * ReDoS（破滅的バックトラッキング）や日本語正規表現の典型的な落とし穴を静的解析する。
 */
export function analyzeRegexSafety(
  pattern: string,
  normalizedFlags: string
): RegexSafetyWarning[] {
  const warnings: RegexSafetyWarning[] = []
  if (!pattern) return warnings

  // 1. 可変量指定子を含むグループに対する無制限/高上限の反復（ネスト量指定子 ReDoS）
  if (hasNestedQuantifier(pattern)) {
    warnings.push({
      code: 'nested-quantifier',
      severity: 'high',
      title: 'ReDoS（破滅的バックトラッキング）の危険があるネスト量指定子',
      detail:
        '(a+)+ や ([^,]+)* のように可変長の量指定子を含むグループをさらに無制限反復すると、不一致の文字列で指数関数的な処理遅延（ブラウザ応答停止）が起きる恐れがあります。内側の繰り返しを単一文字クラスへまとめるか区切り文字を明示してください。',
    })
  }

  // 2. 重複・接頭辞包含する選択枝を含む反復グループ（例: (a|aa)+, (a|a)+）
  if (hasAmbiguousAlternationQuantifier(pattern)) {
    warnings.push({
      code: 'ambiguous-alternation',
      severity: 'high',
      title: 'ReDoSの危険がある重複選択枝の反復（(a|aa)+ 型）',
      detail:
        '同一または接頭辞が重なる選択肢を含むグループに + / * などの反復を付けると、分割パターンの組み合わせ爆発でブラウザ応答停止の原因になります。共通接頭辞を括り出すか選択肢が排他になるよう書き換えてください。',
    })
  }

  // 3. 文字クラス外で隣接・重複する無制限ワイルドカード（.*.*, .+.+, \w+\w+ 等）
  if (hasOverlappingWildcard(pattern)) {
    warnings.push({
      code: 'overlapping-wildcard',
      severity: 'medium',
      title: '重複する無制限量指定子（.*.* / \\w+\\w+ 等）によるバックトラック増加',
      detail:
        '1つのパターン内で .* や \\w+ のような広範な無制限繰り返しが連続すると、長い行で多項式的な総当たり探索が発生します。否定文字クラス（[^...]*）やアンカーへの置き換えを推奨します。',
    })
  }

  // 4. Unicodeプロパティエスケープ使用時の u / v フラグ漏れ
  if (
    /\\[pP]\{[^}]+\}/.test(pattern) &&
    !normalizedFlags.includes('u') &&
    !normalizedFlags.includes('v')
  ) {
    warnings.push({
      code: 'missing-unicode-flag',
      severity: 'high',
      title: '\\p{...} を使うには「u」フラグが必要です',
      detail:
        'JavaScript の正規表現で \\p{Script=Han} などの Unicode プロパティエスケープを有効にするには、フラグ欄の「u（Unicode）」をオンにしてください。',
    })
  }

  // 5. 日本語実務で頻出する [一-龠] の漏れ注意
  if (pattern.includes('一-龠')) {
    warnings.push({
      code: 'kanji-range-pitfall',
      severity: 'info',
      title: '日本語実務ヒント: [一-龠] では「々」「〇」「ヶ」やサロゲートペア漢字が漏れます',
      detail:
        '「佐々木」の「々」や「𠮷（つちよし）」を含めて判定したい場合は、uフラグを有効にした [\\p{Script=Han}々〇ヶ]+ の利用が安全です。',
    })
  }

  // 6. 日本語実務で頻出する [ァ-ン] の「ヴ」「ー」漏れ注意
  if (pattern.includes('ァ-ン')) {
    warnings.push({
      code: 'katakana-range-pitfall',
      severity: 'info',
      title: '日本語実務ヒント: [ァ-ン] では「ヴ」「ヵ」「ヶ」および長音符「ー」が漏れます',
      detail:
        'カタカナ表記全体を扱う場合は [ァ-ヶー]（必要に応じて中黒「・」や空白も追加）を指定してください。',
    })
  }

  return warnings
}

interface ParsedQuantifier {
  matched: boolean
  isVariable: boolean
  isUnboundedOrHigh: boolean
  nextIdx: number
}

function parseQuantifierAt(pattern: string, idx: number): ParsedQuantifier {
  if (idx >= pattern.length) {
    return { matched: false, isVariable: false, isUnboundedOrHigh: false, nextIdx: idx }
  }
  const ch = pattern[idx]
  if (ch === '+' || ch === '*') {
    const lazySkip = pattern[idx + 1] === '?' ? 2 : 1
    return {
      matched: true,
      isVariable: true,
      isUnboundedOrHigh: true,
      nextIdx: idx + lazySkip,
    }
  }
  if (ch === '{') {
    const m = /^\{(\d+)(?:,(\d*))?\}\??/.exec(pattern.slice(idx))
    if (m) {
      const min = Number(m[1])
      const hasComma = m[0].includes(',')
      const max =
        !hasComma
          ? min
          : m[2] === undefined || m[2] === ''
            ? Infinity
            : Number(m[2])
      // 固定回数 {n} は分割曖昧性を生まないため isVariable=false とし、
      // 可変範囲 {m,n} (m !== n) または無制限 {m,} のみを可変量指定子とする
      const isVariable = hasComma && max !== min
      const isUnboundedOrHigh =
        (hasComma && (max === Infinity || max >= 10)) || (!hasComma && min >= 10)
      return {
        matched: true,
        isVariable,
        isUnboundedOrHigh,
        nextIdx: idx + m[0].length,
      }
    }
  }
  return { matched: false, isVariable: false, isUnboundedOrHigh: false, nextIdx: idx }
}

/**
 * 内部に可変長量指定子（+, *, {m,n}）を含み、かつ外側にも無制限/高上限量指定子が付く
 * グループを検出する。IPv4 `(?:\d{1,3}\.){3}\d{1,3}` や MAC `(?:\w{2}:){5}\w{2}` のような
 * 小さな固定回数・固定長グループは誤遮断しない。
 */
function hasNestedQuantifier(pattern: string): boolean {
  let inCharClass = false
  const groupHasInnerVariableQuantifier: boolean[] = []

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]
    if (ch === '\\') {
      i += 1
      continue
    }
    if (inCharClass) {
      if (ch === ']') {
        inCharClass = false
        const q = parseQuantifierAt(pattern, i + 1)
        if (q.isVariable && groupHasInnerVariableQuantifier.length > 0) {
          groupHasInnerVariableQuantifier[
            groupHasInnerVariableQuantifier.length - 1
          ] = true
        }
        if (q.matched) {
          i = q.nextIdx - 1
        }
      }
      continue
    }
    if (ch === '[') {
      inCharClass = true
      continue
    }
    if (ch === '(') {
      groupHasInnerVariableQuantifier.push(false)
      continue
    }
    if (ch === ')') {
      const innerHadVar = groupHasInnerVariableQuantifier.pop() ?? false
      const outerQ = parseQuantifierAt(pattern, i + 1)
      if (innerHadVar && outerQ.isUnboundedOrHigh) {
        return true
      }
      if (
        (innerHadVar || outerQ.isVariable) &&
        groupHasInnerVariableQuantifier.length > 0
      ) {
        groupHasInnerVariableQuantifier[
          groupHasInnerVariableQuantifier.length - 1
        ] = true
      }
      if (outerQ.matched) {
        i = outerQ.nextIdx - 1
      }
      continue
    }

    const q = parseQuantifierAt(pattern, i)
    if (q.matched) {
      if (q.isVariable && groupHasInnerVariableQuantifier.length > 0) {
        groupHasInnerVariableQuantifier[
          groupHasInnerVariableQuantifier.length - 1
        ] = true
      }
      i = q.nextIdx - 1
    }
  }

  return false
}

function stripGroupHeader(groupInner: string): string {
  if (groupInner.startsWith('?:')) return groupInner.slice(2)
  const named = /^\?<[A-Za-z_$][\w$]*>/.exec(groupInner)
  if (named) return groupInner.slice(named[0].length)
  return groupInner
}

function splitTopLevelAlternatives(groupBody: string): string[] {
  const parts: string[] = []
  let depth = 0
  let inClass = false
  let start = 0
  for (let i = 0; i < groupBody.length; i++) {
    const ch = groupBody[i]
    if (ch === '\\') {
      i += 1
      continue
    }
    if (inClass) {
      if (ch === ']') inClass = false
      continue
    }
    if (ch === '[') {
      inClass = true
      continue
    }
    if (ch === '(') {
      depth += 1
      continue
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (ch === '|' && depth === 0) {
      parts.push(groupBody.slice(start, i))
      start = i + 1
    }
  }
  parts.push(groupBody.slice(start))
  return parts
}

function areAlternativesAmbiguous(branches: string[]): boolean {
  if (branches.length < 2) return false
  const cleaned = branches.map((b) => b.trim()).filter((b) => b.length > 0)
  if (cleaned.length < 2) return false

  for (let i = 0; i < cleaned.length; i++) {
    for (let j = i + 1; j < cleaned.length; j++) {
      const a = cleaned[i]
      const b = cleaned[j]
      if (a === b) return true
      // リテラル同士で一方が他方の接頭辞（例: a と aa, ab と a）
      if (a.startsWith(b) || b.startsWith(a)) return true
      // 一方が汎用ワイルドカード '.' のみ、または両方が同一の汎用クラスで始まる（例: \w と \w+）
      if (a === '.' || b === '.') return true
      if (
        (a.startsWith('\\w') && b.startsWith('\\w')) ||
        (a.startsWith('\\d') && b.startsWith('\\d')) ||
        (a.startsWith('\\s') && b.startsWith('\\s'))
      ) {
        return true
      }
    }
  }
  return false
}

/**
 * `(a|aa)+` / `(a|a)+` のような重複・接頭辞包含選択枝の無制限反復を検出する。
 */
function hasAmbiguousAlternationQuantifier(pattern: string): boolean {
  let inCharClass = false
  const openStack: number[] = []

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]
    if (ch === '\\') {
      i += 1
      continue
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false
      continue
    }
    if (ch === '[') {
      inCharClass = true
      continue
    }
    if (ch === '(') {
      openStack.push(i)
      continue
    }
    if (ch === ')') {
      const startIdx = openStack.pop()
      if (startIdx === undefined) continue
      const outerQ = parseQuantifierAt(pattern, i + 1)
      if (outerQ.isUnboundedOrHigh) {
        const innerRaw = pattern.slice(startIdx + 1, i)
        if (!/^\?(?:[=!]|<[=!])/.test(innerRaw)) {
          const body = stripGroupHeader(innerRaw)
          const branches = splitTopLevelAlternatives(body)
          if (areAlternativesAmbiguous(branches)) {
            return true
          }
        }
      }
      if (outerQ.matched) {
        i = outerQ.nextIdx - 1
      }
    }
  }
  return false
}

/**
 * 文字クラス [...] やエスケープを除外し、隣接する広範な無制限量指定子
 * （.*.*, .+.+, \w+\w+, \d+\d+, \s+\s+）を検出する。
 */
function hasOverlappingWildcard(pattern: string): boolean {
  let inCharClass = false
  let prevBroadToken: string | null = null

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]
    if (inCharClass) {
      if (ch === '\\') {
        i += 1
        continue
      }
      if (ch === ']') {
        inCharClass = false
      }
      continue
    }

    if (ch === '[') {
      inCharClass = true
      prevBroadToken = null
      continue
    }

    let token: string | null = null
    let afterTokenIdx = i + 1

    if (ch === '.') {
      token = '.'
    } else if (ch === '\\' && i + 1 < pattern.length) {
      const next = pattern[i + 1]
      if (next === 'w' || next === 'd' || next === 's') {
        token = `\\${next}`
        afterTokenIdx = i + 2
      } else {
        i += 1
        prevBroadToken = null
        continue
      }
    } else if (ch === '(' && pattern.slice(i, i + 3) === '(?:') {
      // 非キャプチャグループ開始は隣接関係を維持
      i += 2
      continue
    } else if (ch === ')') {
      continue
    } else {
      prevBroadToken = null
      continue
    }

    const q = parseQuantifierAt(pattern, afterTokenIdx)
    if (token && q.isUnboundedOrHigh) {
      if (
        prevBroadToken !== null &&
        (prevBroadToken === token || prevBroadToken === '.' || token === '.')
      ) {
        return true
      }
      prevBroadToken = token
      i = q.nextIdx - 1
    } else {
      prevBroadToken = null
      i = afterTokenIdx - 1
    }
  }

  return false
}

function advanceIndexSafely(
  text: string,
  index: number,
  unicodeMode: boolean
): number {
  if (!unicodeMode || index >= text.length) {
    return index + 1
  }
  const code = text.codePointAt(index)
  return code !== undefined && code > 0xffff ? index + 2 : index + 1
}

function buildLineStartOffsets(text: string): number[] {
  const starts = [0]
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1)
    }
  }
  return starts
}

function resolveLineAndColumn(
  text: string,
  lineStarts: number[],
  offset: number
): { line: number; column: number } {
  let lo = 0
  let hi = lineStarts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lineStarts[mid] <= offset) {
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  const lineIdx = Math.max(0, hi)
  const lineSlice = text.slice(lineStarts[lineIdx], offset)
  // サロゲートペアを1文字として数えるコードポイント基準の列番号
  const codePointColumn = Array.from(lineSlice).length + 1
  return {
    line: lineIdx + 1,
    column: codePointColumn,
  }
}

function translateRegexSyntaxError(rawError: string): string {
  if (/Invalid regular expression flags/i.test(rawError)) {
    return '指定されたフラグの組み合わせが無効です（g, i, m, s, u 等を確認してください）。'
  }
  if (/Unterminated group/i.test(rawError)) {
    return '丸括弧 (...) が閉じられていません。対応する閉じ括弧「)」を確認してください。'
  }
  if (/Unterminated character class/i.test(rawError)) {
    return '角括弧 [...]（文字クラス）が閉じられていません。対応する「]」を確認してください。'
  }
  if (/Nothing to repeat/i.test(rawError)) {
    return '量指定子（*, +, ?, {n}）の直前に繰り返し対象の文字・グループがありません。記号自体を探す場合は \\* や \\+ のようにエスケープしてください。'
  }
  if (/Invalid escape|Lone quantifier brackets/i.test(rawError)) {
    return 'uフラグ有効時は無効なエスケープシーケンス（不要な \\）や未エスケープの波括弧がエラーになります。'
  }
  if (/Invalid property name|Unicode property/i.test(rawError)) {
    return 'Unicodeプロパティ名（\\p{...}）の綴りが正しくありません（例: \\p{Script=Han}, \\p{Number}）。'
  }
  if (/Range out of order in character class/i.test(rawError)) {
    return '文字クラス [...] 内の範囲指定（A-Z 等）の開始文字コードが終了文字コードより大きくなっています。'
  }
  return '正規表現の構文エラーです。括弧の対応やバックスラッシュのエスケープを確認してください。'
}

export function decodeReplacementEscapes(rawReplacement: string): string {
  let out = ''
  for (let i = 0; i < rawReplacement.length; i++) {
    const ch = rawReplacement[i]
    if (ch === '\\' && i + 1 < rawReplacement.length) {
      const next = rawReplacement[i + 1]
      if (next === 'n') {
        out += '\n'
        i += 1
        continue
      }
      if (next === 't') {
        out += '\t'
        i += 1
        continue
      }
      if (next === 'r') {
        out += '\r'
        i += 1
        continue
      }
      if (next === '\\') {
        out += '\\'
        i += 1
        continue
      }
    }
    out += ch
  }
  return out
}

/**
 * 文字クラス [...] 以外の箇所にある JS 名前付きグループ `(?<name>` を
 * Python / RE2 互換の `(?P<name>` へ変換する。後読み `(?<=` / `(?<!` はそのまま保持。
 */
function convertNamedGroupsToPStyle(pattern: string): {
  converted: string
  convertedCount: number
  hasLookaround: boolean
  hasCapturingGroup: boolean
} {
  let out = ''
  let inClass = false
  let convertedCount = 0
  let hasLookaround = false
  let hasCapturingGroup = false

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]
    if (ch === '\\' && i + 1 < pattern.length) {
      out += ch + pattern[i + 1]
      i += 1
      continue
    }
    if (inClass) {
      if (ch === ']') inClass = false
      out += ch
      continue
    }
    if (ch === '[') {
      inClass = true
      out += ch
      continue
    }
    if (ch === '(') {
      const rest = pattern.slice(i)
      if (/^\(\?(?:[=!]|<[=!])/.test(rest)) {
        hasLookaround = true
        out += ch
        continue
      }
      const namedMatch = /^\(\?<([A-Za-z_$][\w$]*)>/.exec(rest)
      if (namedMatch) {
        convertedCount += 1
        hasCapturingGroup = true
        out += `(?P<${namedMatch[1]}>`
        i += namedMatch[0].length - 1
        continue
      }
      if (!rest.startsWith('(?:')) {
        hasCapturingGroup = true
      }
    }
    out += ch
  }

  return { converted: out, convertedCount, hasLookaround, hasCapturingGroup }
}

export function buildCodeSnippets(pattern: string, flags: string): CodeSnippets {
  const escapedForJsLiteral = escapeJsRegexLiteral(pattern)
  const javascript = [
    `const regex = /${escapedForJsLiteral}/${flags};`,
    flags.includes('g')
      ? `const matches = Array.from(text.matchAll(regex), (m) => m[0]);`
      : `const isMatch = regex.test(text);`,
  ].join('\n')

  const { converted: pStylePattern, convertedCount, hasLookaround, hasCapturingGroup } =
    convertNamedGroupsToPStyle(pattern)

  const pyFlags: string[] = []
  if (flags.includes('i')) pyFlags.push('re.IGNORECASE')
  if (flags.includes('m')) pyFlags.push('re.MULTILINE')
  if (flags.includes('s')) pyFlags.push('re.DOTALL')
  const pyFlagArg = pyFlags.length > 0 ? `, ${pyFlags.join(' | ')}` : ''
  const pySafePattern = pStylePattern
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
  const python = [
    `import re`,
    `pattern = re.compile('${pySafePattern}'${pyFlagArg})`,
    flags.includes('g')
      ? `matches = [m.group(0) for m in pattern.finditer(text)]`
      : `match = pattern.search(text)`,
  ].join('\n')

  const pythonNotes: string[] = []
  if (convertedCount > 0) {
    pythonNotes.push('名前付きグループ (?<name>) を Python 記法 (?P<name>) へ自動変換済み')
  }
  if (/\\[pP]\{[^}]+\}/.test(pattern)) {
    pythonNotes.push(
      '\\p{...} は Python 標準 re 非対応です（サードパーティ regex モジュールを使用してください）'
    )
  }

  // Google スプレッドシート（RE2 エンジン）向け変換＆互換診断
  const re2InlineFlags = `${flags.includes('i') ? 'i' : ''}${flags.includes('m') ? 'm' : ''}${flags.includes('s') ? 's' : ''}`
  const re2Body = pStylePattern
    .replace(/\\p\{Script=([A-Za-z_]+)\}/g, '\\p{$1}')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
  const re2Pattern = re2InlineFlags ? `(?${re2InlineFlags})${re2Body}` : re2Body
  const sheetPattern = re2Pattern.replace(/"/g, '""')
  const spreadsheet = [
    `=REGEXMATCH(A1, "${sheetPattern}")`,
    `=REGEXEXTRACT(A1, "${sheetPattern}")`,
  ].join('\n')

  const spreadsheetNotes: string[] = []
  if (hasLookaround) {
    spreadsheetNotes.push(
      '先読み・後読み（(?<!...), (?!...) 等）はスプレッドシート（RE2）非対応のため #VALUE! になります。境界条件を除いて使用してください'
    )
  }
  if (hasCapturingGroup) {
    spreadsheetNotes.push(
      'REGEXEXTRACT はキャプチャグループ (...) があるとグループ部分のみを返します。全体抽出時は (?:...) へ変更してください'
    )
  }
  if (/\\p\{Script=[A-Za-z_]+\}/.test(pattern)) {
    spreadsheetNotes.push('\\p{Script=...} を RE2 互換の \\p{...} へ自動変換済み')
  }

  return { javascript, python, spreadsheet, pythonNotes, spreadsheetNotes }
}

/**
 * 正規表現の評価・ハイライト分割・キャプチャ抽出・置換プレビューを一括実行する。
 */
export function evaluateRegex(input: RegexEvalInput): RegexEvalResult {
  const rawPattern = String(input.pattern ?? '')
  const { flags: normalizedFlags, hadConflictingUnicodeFlags } =
    normalizeRegexFlags(input.flags ?? '')
  const rawText = String(input.testText ?? '')
  const truncatedInput = rawText.length > MAX_TEST_TEXT_LENGTH
  const omittedInputChars = truncatedInput
    ? rawText.length - MAX_TEST_TEXT_LENGTH
    : 0
  const targetText = truncatedInput
    ? rawText.slice(0, MAX_TEST_TEXT_LENGTH)
    : rawText
  const rawReplacement = String(input.replacement ?? '')
  const interpretEscapes = input.interpretEscapes ?? true

  const warnings = analyzeRegexSafety(rawPattern, normalizedFlags)
  if (hadConflictingUnicodeFlags) {
    warnings.push({
      code: 'conflicting-unicode-flags',
      severity: 'info',
      title: 'u フラグと v フラグは同時指定できないため v フラグを優先しました',
      detail: 'JavaScript 仕様上、u と v は排他的です。',
    })
  }

  const codeSnippets = buildCodeSnippets(rawPattern, normalizedFlags)

  if (rawPattern.length === 0) {
    return {
      isValid: true,
      normalizedFlags,
      errorMessage: null,
      errorHint: null,
      warnings,
      matches: [],
      totalMatchCount: 0,
      truncatedMatches: false,
      truncatedInput,
      omittedInputChars,
      segments: targetText ? [{ type: 'text', text: targetText }] : [],
      extractedLines: '',
      replacementOutput: targetText,
      replacementSkippedReason: null,
      codeSnippets,
    }
  }

  let regex: RegExp
  try {
    regex = new RegExp(rawPattern, normalizedFlags)
  } catch (err) {
    const rawErr = err instanceof Error ? err.message : String(err)
    return {
      isValid: false,
      normalizedFlags,
      errorMessage: rawErr,
      errorHint: translateRegexSyntaxError(rawErr),
      warnings,
      matches: [],
      totalMatchCount: 0,
      truncatedMatches: false,
      truncatedInput,
      omittedInputChars,
      segments: targetText ? [{ type: 'text', text: targetText }] : [],
      extractedLines: '',
      replacementOutput: '',
      replacementSkippedReason:
        '正規表現に構文エラーがあるため、未置換データの誤コピーを防ぐ目的で置換出力を停止しています。',
      codeSnippets,
    }
  }

  // 高リスクReDoSパターン（ネスト量指定子 / 重複選択枝反復）× 20文字超入力のフリーズ防御ガード
  const hasHighRiskRedos = warnings.some(
    (w) => w.code === 'nested-quantifier' || w.code === 'ambiguous-alternation'
  )
  if (hasHighRiskRedos && targetText.length > MAX_HIGH_RISK_REDOS_TEXT_LENGTH) {
    return {
      isValid: false,
      normalizedFlags,
      errorMessage: `Safety guard stopped execution: high-risk ReDoS pattern with input > ${MAX_HIGH_RISK_REDOS_TEXT_LENGTH} chars.`,
      errorHint: `ReDoS高リスクのパターンかつ ${MAX_HIGH_RISK_REDOS_TEXT_LENGTH} 文字超のテキストが入力されたため、ブラウザ応答停止を防ぐ安全ガードが作動しました。パターンを修正するか ${MAX_HIGH_RISK_REDOS_TEXT_LENGTH} 文字以内で検証してください。`,
      warnings,
      matches: [],
      totalMatchCount: 0,
      truncatedMatches: false,
      truncatedInput,
      omittedInputChars,
      segments: [{ type: 'text', text: targetText }],
      extractedLines: '',
      replacementOutput: '',
      replacementSkippedReason:
        'ReDoS安全ガードにより評価を停止しているため、置換出力は生成されていません。',
      codeSnippets,
    }
  }

  const matches: RegexMatchItem[] = []
  const lineStarts = buildLineStartOffsets(targetText)
  // JS の String.prototype.replace と整合させるため反復一致は g フラグ時のみ
  const isIterative = normalizedFlags.includes('g')
  const isUnicode =
    normalizedFlags.includes('u') || normalizedFlags.includes('v')
  let truncatedMatches = false

  if (isIterative) {
    regex.lastIndex = 0
    while (true) {
      const execRes = regex.exec(targetText)
      if (!execRes) break
      if (matches.length >= MAX_MATCH_COUNT) {
        truncatedMatches = true
        break
      }

      const fullMatch = execRes[0]
      const start = execRes.index
      const end = start + fullMatch.length
      const isZeroLength = fullMatch.length === 0
      const { line, column } = resolveLineAndColumn(targetText, lineStarts, start)
      const captures = execRes.slice(1).map((v) => (v === undefined ? null : v))
      const namedGroups: Record<string, string | null> = {}
      if (execRes.groups) {
        for (const [k, v] of Object.entries(execRes.groups)) {
          namedGroups[k] = v === undefined ? null : v
        }
      }

      matches.push({
        index: matches.length,
        matchText: fullMatch,
        start,
        end,
        isZeroLength,
        line,
        column,
        captures,
        namedGroups,
        numberCheck: isZeroLength
          ? null
          : inspectCorporateOrInvoiceNumber(fullMatch),
      })

      if (isZeroLength) {
        if (regex.lastIndex >= targetText.length) {
          break
        }
        regex.lastIndex = advanceIndexSafely(
          targetText,
          regex.lastIndex,
          isUnicode
        )
      }
    }
  } else {
    const execRes = regex.exec(targetText)
    if (execRes) {
      const fullMatch = execRes[0]
      const start = execRes.index
      const end = start + fullMatch.length
      const isZeroLength = fullMatch.length === 0
      const { line, column } = resolveLineAndColumn(targetText, lineStarts, start)
      const captures = execRes.slice(1).map((v) => (v === undefined ? null : v))
      const namedGroups: Record<string, string | null> = {}
      if (execRes.groups) {
        for (const [k, v] of Object.entries(execRes.groups)) {
          namedGroups[k] = v === undefined ? null : v
        }
      }
      matches.push({
        index: 0,
        matchText: fullMatch,
        start,
        end,
        isZeroLength,
        line,
        column,
        captures,
        namedGroups,
        numberCheck: isZeroLength
          ? null
          : inspectCorporateOrInvoiceNumber(fullMatch),
      })
    }
  }

  // ハイライト用セグメント構築（XSSゼロの純粋配列、空文字列ゼロ長一致にも対応）
  const segments: HighlightSegment[] = []
  if (targetText.length > 0 || matches.length > 0) {
    let cursor = 0
    for (const m of matches) {
      if (m.start > cursor) {
        segments.push({
          type: 'text',
          text: targetText.slice(cursor, m.start),
        })
      }
      if (m.isZeroLength) {
        segments.push({
          type: 'zero-match',
          text: '',
          matchIndex: m.index,
        })
        cursor = m.start
      } else {
        segments.push({
          type: 'match',
          text: m.matchText,
          matchIndex: m.index,
        })
        cursor = m.end
      }
    }
    if (cursor < targetText.length) {
      segments.push({
        type: 'text',
        text: targetText.slice(cursor),
      })
    }
  }

  const extractedLines = matches
    .filter((m) => !m.isZeroLength)
    .map((m) => m.matchText)
    .join('\n')

  const effectiveReplacement = interpretEscapes
    ? decodeReplacementEscapes(rawReplacement)
    : rawReplacement
  let replacementOutput = ''
  let replacementSkippedReason: string | null = null
  if (truncatedMatches) {
    replacementSkippedReason = `一致件数が上限（${MAX_MATCH_COUNT.toLocaleString()}件）を超えたため、未置換・部分置換データの誤コピーを防ぐ目的で置換出力を停止しています。入力テキストを分割して実行してください。`
  } else {
    const replaceRegex = new RegExp(rawPattern, normalizedFlags)
    replacementOutput = targetText.replace(replaceRegex, effectiveReplacement)
  }

  return {
    isValid: true,
    normalizedFlags,
    errorMessage: null,
    errorHint: null,
    warnings,
    matches,
    totalMatchCount: matches.length,
    truncatedMatches,
    truncatedInput,
    omittedInputChars,
    segments,
    extractedLines,
    replacementOutput,
    replacementSkippedReason,
    codeSnippets,
  }
}
