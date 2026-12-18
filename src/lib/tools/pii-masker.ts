export type PiiCategory =
  | 'apiKey'
  | 'email'
  | 'phone'
  | 'postalCode'
  | 'ipv4'
  | 'creditCard'
  | 'myNumber'
  | 'organization'
  | 'personName'
  | 'custom'

export interface MaskOptions {
  apiKey: boolean
  email: boolean
  phone: boolean
  postalCode: boolean
  ipv4: boolean
  creditCard: boolean
  myNumber: boolean
  organization: boolean
  personName: boolean
  customTerms: string[]
}

export interface MaskEntry {
  token: string
  original: string
  category: PiiCategory
  count: number
}

export interface MaskSpan {
  start: number
  end: number
  original: string
  category: PiiCategory
  token: string
}

export interface MaskResult {
  maskedText: string
  entries: MaskEntry[]
  spans: MaskSpan[]
  totalReplacements: number
  countsByCategory: Record<PiiCategory, number>
}

export interface RestoreResult {
  restoredText: string
  restoredCount: number
  unresolvedTokens: string[]
}

export const DEFAULT_MASK_OPTIONS: MaskOptions = {
  apiKey: true,
  email: true,
  phone: true,
  postalCode: true,
  ipv4: true,
  creditCard: true,
  myNumber: true,
  organization: true,
  personName: true,
  customTerms: [],
}

const TOKEN_PREFIX: Record<PiiCategory, string> = {
  apiKey: 'SECRET',
  email: 'EMAIL',
  phone: 'TEL',
  postalCode: 'ZIP',
  ipv4: 'IP',
  creditCard: 'CARD',
  myNumber: 'ID12',
  organization: 'ORG',
  personName: 'PERSON',
  custom: 'CUSTOM',
}

const PERSON_STOPWORDS = new Set([
  'お客',
  'お客様',
  '客',
  '皆',
  '皆様',
  'みな',
  'みんな',
  '担当',
  '担当者',
  'ご担当',
  'ご担当者',
  'たんとう',
  'ごたんとう',
  'たんとうしゃ',
  'ごたんとうしゃ',
  '関係',
  '関係者',
  '先方',
  '相手',
  '本人',
  '取引先',
  '顧客',
  '会員',
  '各位',
  'ユーザー',
  'クライアント',
  'スタッフ',
  'メンバー',
  '社員',
  '開発者',
  '誰',
  'だれ',
  'どなた',
  '同',
  '仕',
  '模',
  '有',
  '態',
  '多',
  '一',
  '異',
  '左',
  '右',
  '文',
  '図',
  '貴',
  '神',
  '仏',
  '王',
  '殿',
  '姫',
  '何',
  '奥',
  'おく',
  '旦那',
  '主人',
  '子',
  '陰',
  '兄',
  '姉',
  '父',
  '母',
  '嬢',
  '坊',
  '赤',
  'お兄',
  'お姉',
  'お父',
  'お母',
  'おじい',
  'おばあ',
  'おじ',
  'おば',
  'おこ',
  'おっ',
  'お子',
  'おじょう',
  'おにい',
  'おねえ',
  'おとう',
  'おかあ',
  'じい',
  'ばあ',
  'にい',
  'ねえ',
  'あか',
  'ぼう',
  'たく',
  'まだ',
  'もう',
  'まず',
  'いま',
  'あとで',
  'ぜひ',
  'より',
  'もっと',
  'ずっと',
  'ちゃんと',
  '苦労',
  'ごくろう',
  '馳走',
  'ごちそう',
  '愁傷',
  '世話',
  'おせわ',
  'お疲れ',
  '疲れ',
  'おつかれ',
  'つかれ',
  'おかげ',
  'おたがい',
  'お互い',
  'おまちどお',
  'ごきげん',
  'おきのどく',
  'ごめいふく',
  'おくやみ',
  'おきゃく',
  'きゃく',
  'ありがとう',
  '家族',
  '弊社',
  '貴社',
  '御社',
  '当社',
  '自社',
  '他社',
  '各社',
  '営業',
  '開発',
  '人事',
  '総務',
  '経理',
  '企画',
  '広報',
  '法務',
  '財務',
  '管理',
  '制作',
  '技術',
  '販売',
  '事業',
  '統括',
  '副',
  '前',
  '現',
  '新',
  '元',
  '次期',
  '部長',
  '課長',
  '社長',
  '専務',
  '係長',
  '常務',
  '両',
  '諸',
  '細',
  '主',
  '暴',
  '大',
  '明',
  '暗',
  '愚',
  '賢',
  '若',
  '老',
  '国',
  '彼',
  '源',
  '平',
  '本',
  'こちら',
  'そちら',
  'あちら',
  'どちら',
  'あなた',
  'わたし',
  'わたくし',
  'きょう',
  'きのう',
  'あした',
  'いつも',
  'すべて',
  'おなじ',
  'べつ',
  'ｵｷｬｸ',
  'ﾐﾅ',
  'ﾀﾝﾄｳ',
  'ﾀﾝﾄｳｼｬ',
  'ｵﾂｶﾚ',
])

const BARE_PERSON_STOPWORDS = new Set([
  '未定',
  '調整中',
  '確認中',
  '検討中',
  '対応中',
  '準備中',
  '完了',
  '不要',
  '必要',
  '重要',
  '至急',
  '急ぎ',
  'なし',
  '無し',
  'あり',
  '該当なし',
  '全員',
  '各自',
  '各担当',
  '募集中',
  '不在',
  '代表',
  '窓口',
  '事務局',
  '自動',
  'システム',
  'テスト',
  'サンプル',
  '不明',
  '匿名',
  '以上',
  '以下',
  '上記',
  '下記',
  '同社',
  '確認',
  '了解',
  '承知',
  '対応',
  '検討',
  '調整',
  '連絡',
  '報告',
  '質問',
  '相談',
  '依頼',
  '共有',
  '送付',
  '提出',
  '更新',
  '修正',
  '追加',
  '削除',
  '変更',
  '調査',
  '準備',
  '予定',
  '問題',
  '大丈夫',
  '可能',
  '不可',
  '新規',
  '既存',
  '該当',
  '対象',
  '同様',
  '仕様',
  '内容',
  '詳細',
  '概要',
  '結果',
  '原因',
  '状況',
  '状態',
  '方針',
  '手順',
  '設定',
  '環境',
  '本番',
  '検証',
  '評価',
  '監査',
  '審査',
  '承認',
  '決裁',
  '申請',
  '申込',
  '登録',
  '解除',
  '開始',
  '終了',
  '再開',
  '中止',
  '延期',
  '案件',
  '契約',
  '請求',
  '見積',
  '資料',
  '情報',
  '書類',
  '明細',
  '製品',
  '商品',
  'サービス',
  'データ',
  'ログ',
  '特徴',
  '目標',
  '課題',
  '責任',
  '実績',
  '予算',
  '計画',
  '強み',
  '弱み',
  '理念',
  '戦略',
  '業務',
  '役割',
  '役割分担',
  '担当業務',
  '恐縮',
  '大変恐縮',
  '感謝',
  '幸甚',
  '遺憾',
  '残念',
  '不思議',
  '当然',
  '事実',
  '本音',
  '希望',
  '要望',
  '認識',
  '見解',
  '判断',
  '結論',
  '前提',
  '条件',
  '背景',
  '経緯',
  '目的',
  '理由',
  '根拠',
  '証拠',
  '基準',
  '標準',
  '原則',
  '例外',
  '注意',
  '警告',
  '参考',
  '補足',
  '追伸',
  '東京',
  '大阪',
  '名古屋',
  '福岡',
  '札幌',
  '日本',
  'お疲れ様',
  'ご苦労様',
  'お世話様',
])

const BARE_PERSON_NON_NAME_SUFFIX_RE =
  /(?:株式会社|有限会社|合同会社|合資会社|法人|協会|組合|委員会|事務局|センター|グループ|チーム|プロジェクト|事業部|本部|支店|支社|本社|営業所|工場|店舗|窓口|課長|部長|社長|専務|係長|常務|主任|担当|担当者|責任者|承認者|作成者|済み|予定|完了|不可|可能|不要|必須|あり|なし|無し|[部課室係班局省庁社店会所員者品物書状表図案件点分回日月年時度率値数額費料金税法制性化力感的等他別各全未非無不中済前後用先元側内外上下])$/

const EMAIL_HEADER_GENERIC_NAME_RE =
  /^(?:no[- ]?reply|noreply|do[- ]?not[- ]?reply|support|customer support|support team|help ?desk|admin|administrator|system|system notification|notification|notifications|info|sales|sales team|billing|billing desk|accounts|security|postmaster|mailer[- ]?daemon|webmaster|github|github actions|google|google alerts|alerts|team|staff|hr|pr|press|contact|inquiry|service|desk|サポート窓口|カスタマーサポート|システム通知|自動送信|事務局|お問い合わせ窓口|お知らせ)$/i

const EMAIL_HEADER_ORG_INDICATOR_RE =
  /(?:株式会社|有限会社|合同会社|合資会社|一般社団法人|公益社団法人|一般財団法人|公益財団法人|NPO法人|\b(?:Inc|Ltd|Corp|Corporation|LLC|LLP|Co|Company|Group|Team|Desk|Support|Admin|System)\.?$)/i

const SECRET_KEY_PUBLIC_EXACT = new Set([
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

const SECRET_KEY_PUBLIC_PREFIX_RE =
  /^(?:next_public_|vite_|public_|react_app_public_|nuxt_public_|is_|has_|enable_|use_|allow_|disable_)/
const SECRET_KEY_PUBLIC_SUFFIX_RE =
  /(?:_timeout|_timeout_ms|_enabled|_disable|_disabled|_port|_host|_hostname|_region|_zone|_mode|_level|_count|_size|_ttl|_limit|_length|_expiry|_expires_in|_duration|_interval|_name|_label|_arn|_prefix|_suffix|_path|_dir|_format|_type|_header|_base_url|_url_base)$/
const SECRET_KEY_NAME_RE =
  /(?:^|_)(?:password|passwd|passphrase|pwd|secret|private_key|priv_key|signing_key|encryption_key|master_key|api_key|apikey|access_key|secret_key|auth_key|client_secret|webhook_secret|access_token|refresh_token|id_token|auth_token|api_token|bearer_token|jwt_secret|token|credential|credentials|dsn|connection_string|webhook_url|database_url|db_url|postgres_url|postgresql_url|mysql_url|redis_url|mongo_uri|mongodb_uri|amqp_url|broker_url|salt|hmac|tls_key|ssl_key)(?:_|$)/
const SECRET_URL_KEY_RE =
  /(?:^|_)(?:dsn|connection_string|webhook_url|database_url|db_url|postgres_url|postgresql_url|mysql_url|redis_url|mongo_uri|mongodb_uri|amqp_url|broker_url)(?:_|$)/
const SECRET_PASSWORD_KEY_RE =
  /(?:^|_)(?:password|passwd|passphrase|pwd|secret)(?:_|$)/
const NON_SECRET_PLACEHOLDER_VALUE_RE =
  /^(?:true|false|null|nil|none|undefined|empty|changeme|change_me|replace_me|todo|redacted|masked|your[_-][a-z0-9_-]+|\*{3,}|x{4,}|<[^<>]+>|\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|\[[A-Z0-9]+_\d+\])$/i

const PHONE_PATTERN_RE =
  /(?<![0-9A-Za-z-])(?:\+81[-‐‑–—−－ \t]?\d{1,4}[-‐‑–—−－ \t]\d{1,4}[-‐‑–—−－ \t]\d{3,4}|0\d{1,4}[ \t]?\(\d{1,4}\)[ \t‐‑–—−－-]?\d{3,4}|\(0\d{1,4}\)[ \t‐‑–—−－-]?\d{1,4}[-‐‑–—−－ \t]\d{3,4}|0\d{1,4}[-‐‑–—−－]\d{1,4}[-‐‑–—−－]\d{3,4}|0\d{1,4}[ \t\u3000]\d{1,4}[ \t\u3000]\d{3,4}|0[5789]0\d{8}|0120\d{6}|0800\d{7})(?![0-9A-Za-z-])/g

const ORG_PREFIX_RE =
  /(?:株式会社|有限会社|合同会社|合資会社|一般社団法人|公益社団法人|一般財団法人|公益財団法人|特定非営利活動法人|NPO法人)/gu
const ORG_HIRA_STOP_PREFIX_RE =
  /^(?:から|より|まで|にて|では|には|とは|への|での|との|など|について|に関して|です|ます|でした|ません|または|および|ならびに|もしくは|あるいは|という|といった|宛て?)/
const ORG_HIRA_STOP_PARTICLE_RE =
  /(?:から|より|まで|にて|では|には|とは|への|での|との|など|について|に関して|です|ます|でした|ません|または|および|ならびに|もしくは|あるいは|という|といった|宛て?)/
const ORG_NON_HIRA_BODY_RE =
  /^[A-Za-z0-9\p{Script=Han}\p{Script=Katakana}ー・々ヶ&._-]{1,24}/u
const ORG_HIRA_RUN_RE = /^[\p{Script=Hiragana}ー]{1,10}/u
const ORG_TRAILING_SINGLE_PARTICLE_RE = /[のはがをにへとでやも]$/
const ORG_CONTINUATION_SUFFIX_RE =
  /^(?:工務店|設計|製作所|製造所|研究所|総合研究所|総研|商店|商事|産業|工業|建設|不動産|運輸|物流|企画|開発|出版|印刷|薬局|医院|クリニック|銀行|証券|保険|電機|電子|食品|通信|放送|新聞|サービス|システム|ソフト|ソリューション|ソリューションズ|テクノロジー|テクノロジーズ|テック|ラボ|スタジオ|ワークス|グループ|センター|ハウス|ホーム|ホールディングス|メディア|デザイン|クラフト|ベース|フロンティア|ネット|クラウド)/
const ORG_SUFFIX_HIRA_RE =
  /(?<=^|[\s、。,.「『（(\[:：/／・のはがをにへとでやも])([\p{Script=Hiragana}ー]{2,8})([A-Za-z0-9\p{Script=Han}\p{Script=Katakana}ー・々ヶ&_-]{0,16})[ \u3000]?(?:株式会社|有限会社|合同会社|合資会社)/gu
const ORG_SUFFIX_NON_HIRA_RE =
  /[A-Za-z0-9\p{Script=Han}\p{Script=Katakana}ー・々ヶ&_-]{1,24}[ \u3000]?(?:株式会社|有限会社|合同会社|合資会社)/gu
const ORG_GENERIC_BODY_RE =
  /^(?:新規|既存|該当|対象|上記|下記|以下|弊社|貴社|御社|当社|自社|他社|各社|取引先|関連|子会社|親会社|グループ)$/
const ORG_HIRA_NON_ORG_PREFIX_RE =
  /(?:[のはがをにへとでやも]|から|より|まで|にて|など|これ|それ|あれ|この|その|あの|また|およ|なら)$/

const PERSON_PATTERN_RE =
  /(?<![A-Za-z0-9\p{Script=Han}\p{Script=Katakana}\uFF66-\uFF9Fー々ヶ])(?:(?:[\p{Script=Han}々ヶ]{1,5}(?:[ \t\u3000]?[\p{Script=Han}々ヶ]{1,5})?|[\p{Script=Katakana}ー]{2,10}(?:[ \t\u3000・][\p{Script=Katakana}ー]{2,10})?|[\uFF66-\uFF9F]{2,12}(?:[ \t\u3000][\uFF66-\uFF9F]{2,12})?)(?:[ \t\u3000]?(?:様(?![式子々相態変替])|さん|くん|ちゃん|君(?![主臨])|氏(?![名族神])|殿(?![堂下様]))|(?:部長|課長|社長|専務|係長|常務))|[\p{Script=Han}々ヶ]{1,3}[ \t\u3000]?(?![のはがをにへとでやも])[\p{Script=Hiragana}ー]{2,4}[ \t\u3000]?(?:様(?![式子々相態変替])|さん|くん|ちゃん))/gu
const PERSON_HIRA_PATTERN_RE =
  /(?:(?<=^|[\s、。,.「『（(\[:：/／・])|(?<=[^\p{Script=Hiragana}][のはがをにへとでやも]))[\p{Script=Hiragana}ー]{2,8}?(?:[ \t\u3000][\p{Script=Hiragana}ー]{2,6}?)?[ \t\u3000]?(?:様(?![式子々相態変替])|さん|くん(?![でだのな])|ちゃん(?!と(?:し|確認|見|読|書|作|言|話|伝|対応|管理|整理|動|残|守|入|出|取|付|送|届|返|直|整|調べ))|氏(?![名族神])|殿(?![堂下様]))/gu
const PERSON_HONORIFIC_RE =
  /[ \t\u3000]?(?:様|さん|くん|ちゃん|君|氏|殿|部長|課長|社長|専務|係長|常務)$/
const PERSON_FOLLOWING_HONORIFIC_RE =
  /^[ \t\u3000]?(?:様|さん|くん|ちゃん|君|氏|殿|部長|課長|社長|専務|係長|常務)/
const PERSON_CORE_SUFFIX_STOP_RE =
  /(?:者|取引先|顧客|会員|各位|皆様|先方|相手|本人|担当|関係|家族|お客)$/
const PERSON_ROLE_PREFIX_STOP_RE =
  /(?:営業|開発|人事|総務|経理|企画|広報|法務|財務|管理|制作|技術|販売|事業|統括|本部|支店|支社|工場|店舗|弊社|貴社|御社|当社|自社|他社|各社|開発本|営業本|事業本|管理本|統括本)$/

const PERSON_LABEL_RE =
  /(?:ご?担当者名?|担当|責任者|承認者|決裁者|作成者|起案者|記入者|報告者|連絡先担当|営業担当|窓口担当|お?名前|ご?氏名|氏名|代表者|申込者|申請者|依頼者|送信者|差出人|宛名|署名)[ \t\u3000]*[:：][ \t\u3000]*((?:[\p{Script=Han}々ヶ]{1,4}(?:[ \t\u3000][\p{Script=Han}々ヶ]{1,4})?|[\p{Script=Katakana}ー]{2,10}(?:[ \t\u3000・][\p{Script=Katakana}ー]{2,10})?|[\uFF66-\uFF9F]{2,12}(?:[ \t\u3000][\uFF66-\uFF9F]{2,12})?|[\p{Script=Hiragana}ー]{2,8}(?:[ \t\u3000][\p{Script=Hiragana}ー]{2,6})?|[A-Za-z][A-Za-z.'-]{1,20}[ \t]+[A-Za-z][A-Za-z.'-]{1,20}))(?=$|[\s、。,.（(「『【\[/／・\n\r]|様|さん|くん|君|ちゃん|氏|殿|部長|課長|社長|専務|係長|常務)/gu

const EMAIL_HEADER_DISPLAY_NAME_RE =
  /^(?:From|To|Cc|CC|Bcc|BCC|Reply-To|Sender)[ \t]*:[ \t]*(?:"([^"\r\n]{2,50})"|([A-Za-z][A-Za-z.'-]{1,24}(?:[ \t]+[A-Za-z][A-Za-z.'-]{1,24}){1,3}|[\p{Script=Han}々ヶ]{1,5}(?:[ \t\u3000][\p{Script=Han}々ヶ]{1,5})?|[\p{Script=Katakana}ー]{2,10}(?:[ \t\u3000・][\p{Script=Katakana}ー]{2,10})?|[\p{Script=Hiragana}ー]{2,10}(?:[ \t\u3000][\p{Script=Hiragana}ー]{2,10})?))[ \t]*<[^>\s@]+@[^>\s@]+>/gmu

const TOKEN_EXACT_RE = /^\[([A-Z0-9]+)_(\d+)\]$/
const UNRESOLVED_TOKEN_RE =
  /(?:\\\[(?:SECRET|EMAIL|TEL|ZIP|IP|CARD|ID12|ORG|PERSON|CUSTOM)\\?_\d+\\\]|\[(?:SECRET|EMAIL|TEL|ZIP|IP|CARD|ID12|ORG|PERSON|CUSTOM)\\?_\d+\]|［(?:SECRET|EMAIL|TEL|ZIP|IP|CARD|ID12|ORG|PERSON|CUSTOM)_\d+］)/g

export function passesLuhnCheck(digitsOnly: string): boolean {
  if (!/^\d{13,19}$/.test(digitsOnly)) return false
  let sum = 0
  let doubleDigit = false
  for (let i = digitsOnly.length - 1; i >= 0; i--) {
    let digit = Number(digitsOnly[i])
    if (doubleDigit) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    doubleDigit = !doubleDigit
  }
  return sum % 10 === 0
}

interface CandidateMatch {
  start: number
  end: number
  original: string
  category: PiiCategory
  priority: number
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function collectPatternMatches(
  text: string,
  regex: RegExp,
  category: PiiCategory,
  priority: number,
  predicate?: (matched: string) => boolean
): CandidateMatch[] {
  const matches: CandidateMatch[] = []
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`
  const re = new RegExp(regex.source, flags)
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const matched = m[0]
    if (!matched) {
      re.lastIndex += 1
      continue
    }
    if (!predicate || predicate(matched)) {
      matches.push({
        start: m.index,
        end: m.index + matched.length,
        original: matched,
        category,
        priority,
      })
    }
  }
  return matches
}

/**
 * 全角の英数字・ハイフン・括弧・プラスを半角へ置き換えた「検出用の写し」を作る。
 * どれも1文字→1文字なので位置はずれず、見つけた範囲は元の文字列から切り出せる。
 * 日本語の文書では「０３－１２３４－５６７８」「〒１００－０００１」のような全角表記が多く、
 * 半角だけを前提にした検出では素通りしていた（2026-12-18 の実測で判明）。
 */
function toHalfWidthDigitText(text: string): string {
  return text
    // 数字にはさまれた長音記号「ー」と数学のマイナス「−」も区切りとして扱う（〒１００ー０００１ など）
    .replace(/(?<=[0-9\uFF10-\uFF19])[\u30FC\u2212](?=[0-9\uFF10-\uFF19])/g, '-')
    .replace(/[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\uFF0D\uFF08\uFF09\uFF0B]/g, (ch) => {
    if (ch === '\uFF0D') return '-'
    if (ch === '\uFF08') return '('
    if (ch === '\uFF09') return ')'
    if (ch === '\uFF0B') return '+'
    return String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
  })
}

function collectHalfWidthPatternMatches(
  text: string,
  halfWidthText: string,
  regex: RegExp,
  category: PiiCategory,
  priority: number,
  predicate?: (matched: string) => boolean
): CandidateMatch[] {
  return collectPatternMatches(halfWidthText, regex, category, priority, predicate).map((m) => ({
    ...m,
    original: text.slice(m.start, m.end),
  }))
}

function trimOrgSuffixDecorations(value: string, afterText = ''): string {
  let trimmed = value.replace(/(?:御中|様|殿)+$/, '').replace(/[._・-]+$/, '')
  if (
    trimmed.length >= 3 &&
    /(?:(?<![時空間人世])間|[側宛])$/.test(trimmed) &&
    (!afterText || /^[のはがをにへとでやも、。,.）)\s]/.test(afterText))
  ) {
    trimmed = trimmed.slice(0, -1).replace(/[._・-]+$/, '')
  }
  return trimmed
}

function collectOrganizationMatches(text: string): CandidateMatch[] {
  const matches: CandidateMatch[] = []
  let m: RegExpExecArray | null

  // 接頭型（例: 株式会社サンプル商事 / 株式会社はてな / 株式会社みずほ銀行）
  const prefixRe = new RegExp(ORG_PREFIX_RE.source, ORG_PREFIX_RE.flags)
  while ((m = prefixRe.exec(text)) !== null) {
    const pos = m.index + m[0].length
    const afterPrefix = text.slice(pos)
    const spaceMatch = afterPrefix.match(/^[ \u3000]/)
    const bodyStart = pos + (spaceMatch ? 1 : 0)
    const rest = text.slice(bodyStart)
    if (!rest) continue

    let body = ''
    const nonHira = rest.match(ORG_NON_HIRA_BODY_RE)
    if (nonHira) {
      body = trimOrgSuffixDecorations(nonHira[0], rest.slice(nonHira[0].length))
    } else if (/^[\p{Script=Hiragana}]/u.test(rest)) {
      if (ORG_HIRA_STOP_PREFIX_RE.test(rest)) continue
      if (/^[のはがをにへとでやも](?=$|[^\p{Script=Hiragana}])/u.test(rest)) {
        continue
      }
      const hiraMatch = rest.match(ORG_HIRA_RUN_RE)
      if (hiraMatch) {
        let hira = hiraMatch[0]
        let hitBoundary = false
        const stopIdx = hira.search(ORG_HIRA_STOP_PARTICLE_RE)
        if (stopIdx >= 0) {
          hira = hira.slice(0, stopIdx)
          hitBoundary = true
        }
        if (hira.length >= 2 && ORG_TRAILING_SINGLE_PARTICLE_RE.test(hira)) {
          const afterHira = rest.slice(hira.length)
          const keepsNoConnector =
            hira.endsWith('の') && ORG_CONTINUATION_SUFFIX_RE.test(afterHira)
          if (!keepsNoConnector) {
            hira = hira.slice(0, -1)
            hitBoundary = true
          }
        }
        if (!hitBoundary && hira.length > 0) {
          const afterHira = rest.slice(hira.length)
          const cont = afterHira.match(
            /^[A-Za-z0-9\p{Script=Han}\p{Script=Katakana}ー・々ヶ&._-]{1,16}/u
          )
          body = cont
            ? trimOrgSuffixDecorations(
                hira + cont[0],
                afterHira.slice(cont[0].length)
              )
            : hira
        } else {
          body = hira
        }
        if (/^[\p{Script=Hiragana}ー]+$/u.test(body) && body.length < 2) {
          body = ''
        }
      }
    }

    if (body.length >= 1) {
      const end = bodyStart + body.length
      matches.push({
        start: m.index,
        end,
        original: text.slice(m.index, end),
        category: 'organization',
        priority: 69,
      })
    }
  }

  // 接尾型（ひらがな始まり: みずほ銀行株式会社 / はてな株式会社）
  const suffixHiraRe = new RegExp(
    ORG_SUFFIX_HIRA_RE.source,
    ORG_SUFFIX_HIRA_RE.flags
  )
  while ((m = suffixHiraRe.exec(text)) !== null) {
    const matched = m[0]
    if (!matched) {
      suffixHiraRe.lastIndex += 1
      continue
    }
    const hiraLead = m[1] || ''
    if (
      ORG_HIRA_NON_ORG_PREFIX_RE.test(hiraLead) ||
      ORG_HIRA_STOP_PREFIX_RE.test(hiraLead)
    ) {
      continue
    }
    const body = matched
      .replace(/[ \u3000]?(?:株式会社|有限会社|合同会社|合資会社)$/, '')
      .trim()
    if (!body || ORG_GENERIC_BODY_RE.test(body)) continue
    matches.push({
      start: m.index,
      end: m.index + matched.length,
      original: matched,
      category: 'organization',
      priority: 68,
    })
  }

  // 接尾型（漢字・英数字・カタカナ始まり: サンプル商事株式会社）
  const suffixNonHiraRe = new RegExp(
    ORG_SUFFIX_NON_HIRA_RE.source,
    ORG_SUFFIX_NON_HIRA_RE.flags
  )
  while ((m = suffixNonHiraRe.exec(text)) !== null) {
    const matched = m[0]
    if (!matched) {
      suffixNonHiraRe.lastIndex += 1
      continue
    }
    const body = matched
      .replace(/[ \u3000]?(?:株式会社|有限会社|合同会社|合資会社)$/, '')
      .trim()
    if (!body || ORG_GENERIC_BODY_RE.test(body)) continue
    matches.push({
      start: m.index,
      end: m.index + matched.length,
      original: matched,
      category: 'organization',
      priority: 67,
    })
  }

  return matches
}

function normalizeSecretKeyName(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s.]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
}

function isSecretKeyName(rawKey: string): boolean {
  const norm = normalizeSecretKeyName(rawKey)
  if (!norm) return false
  if (SECRET_KEY_PUBLIC_EXACT.has(norm)) return false
  if (SECRET_KEY_PUBLIC_PREFIX_RE.test(norm)) return false
  if (SECRET_KEY_PUBLIC_SUFFIX_RE.test(norm)) return false
  return SECRET_KEY_NAME_RE.test(norm)
}

function isLikelySecretValue(rawKey: string, value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (NON_SECRET_PLACEHOLDER_VALUE_RE.test(trimmed)) return false
  if (/^Bearer\s+/i.test(trimmed)) return false

  const normKey = normalizeSecretKeyName(rawKey)
  const isUrlSecretKey = SECRET_URL_KEY_RE.test(normKey)
  if (/^https?:\/\//i.test(trimmed) && !isUrlSecretKey) return false

  const minLen = SECRET_PASSWORD_KEY_RE.test(normKey) ? 6 : 8
  if (trimmed.length < minLen) return false

  // 単純な英単語（例: token: expired, password: required）を誤検知しないため、
  // 長さ12文字未満では2種類以上の文字種または記号・数字の混在を要求する
  if (trimmed.length < 12) {
    const classes =
      Number(/[a-z]/.test(trimmed)) +
      Number(/[A-Z]/.test(trimmed)) +
      Number(/\d/.test(trimmed)) +
      Number(/[^A-Za-z0-9]/.test(trimmed))
    if (classes < 2) return false
  }

  return true
}

function collectKeyValueSecretMatches(text: string): CandidateMatch[] {
  const matches: CandidateMatch[] = []
  const seen = new Set<string>()
  const pushMatch = (start: number, end: number, rawKey: string) => {
    const value = text.slice(start, end)
    if (!isSecretKeyName(rawKey) || !isLikelySecretValue(rawKey, value)) return
    const key = `${start}:${end}`
    if (seen.has(key)) return
    seen.add(key)
    matches.push({
      start,
      end,
      original: value,
      category: 'apiKey',
      priority: 90,
    })
  }

  let m: RegExpExecArray | null

  // 1. JSON / JS / YAML / ENV の引用符付きキー＆引用符付き値 ("api_key": "...")
  const quotedKvRe =
    /(?:"([A-Za-z][A-Za-z0-9_.-]{1,63})"|'([A-Za-z][A-Za-z0-9_.-]{1,63})')[ \t]*[:=][ \t]*(?:"([^"\r\n]{6,2048})"|'([^'\r\n]{6,2048})')/g
  while ((m = quotedKvRe.exec(text)) !== null) {
    const key = m[1] || m[2] || ''
    const val = m[3] ?? m[4] ?? ''
    if (!val) continue
    const valStart = m.index + m[0].lastIndexOf(val)
    pushMatch(valStart, valStart + val.length, key)
  }

  // 2. 非引用符キー＋引用符付き値 (API_SECRET="...", password: '...')
  const unquotedKeyQuotedValRe =
    /(?<![A-Za-z0-9_.-])([A-Za-z][A-Za-z0-9_.-]{1,63})[ \t]*[:=][ \t]*(?:"([^"\r\n]{6,2048})"|'([^'\r\n]{6,2048})')/g
  while ((m = unquotedKeyQuotedValRe.exec(text)) !== null) {
    const key = m[1] || ''
    const val = m[2] ?? m[3] ?? ''
    if (!val) continue
    const valStart = m.index + m[0].lastIndexOf(val)
    pushMatch(valStart, valStart + val.length, key)
  }

  // 3. ENV / クエリ / ログ形式の KEY=value (AWS_SECRET_ACCESS_KEY=...)
  const envKvRe =
    /(?<![A-Za-z0-9_.-])([A-Za-z][A-Za-z0-9_.-]{1,63})[ \t]*=[ \t]*([A-Za-z0-9._~+/=!@#$%^&*:-]{6,2048})(?=$|[\s,;)\\\]}<>、。'"`])/g
  while ((m = envKvRe.exec(text)) !== null) {
    const key = m[1] || ''
    let val = m[2] || ''
    if (!val) continue
    // URLクエリパラメータの場合は & または # で値を打ち切る
    const prevChar = m.index > 0 ? text[m.index - 1] : ''
    if (prevChar === '?' || prevChar === '&') {
      const cut = val.search(/[&#]/)
      if (cut >= 0) val = val.slice(0, cut)
    }
    if (!val) continue
    const eqPos = m[0].indexOf('=')
    const valOffsetInMatch = m[0].indexOf(val, eqPos + 1)
    if (valOffsetInMatch < 0) continue
    const valStart = m.index + valOffsetInMatch
    pushMatch(valStart, valStart + val.length, key)
  }

  // 4. YAML / ヘッダ / ログ形式の key: value (x-api-key: ..., client_secret: ...)
  const colonKvRe =
    /(?:^|[\n\r{(, \t])([A-Za-z][A-Za-z0-9_-]{2,63})[ \t]*:[ \t]+([A-Za-z0-9._~+/=!@#$%^&*:-]{6,2048})(?=$|[\s,;)\\\]}<>、。'"`])/gm
  while ((m = colonKvRe.exec(text)) !== null) {
    const key = m[1] || ''
    const val = m[2] || ''
    if (!val) continue
    const colonPos = m[0].indexOf(':')
    const valOffsetInMatch = m[0].indexOf(val, colonPos + 1)
    if (valOffsetInMatch < 0) continue
    const valStart = m.index + valOffsetInMatch
    pushMatch(valStart, valStart + val.length, key)
  }

  return matches
}

function isValidJapanesePhone(matched: string): boolean {
  if (matched.startsWith('+81')) {
    const nationalDigits = matched.slice(3).replace(/\D/g, '')
    return /^[1-9]\d{8,9}$/.test(nationalDigits)
  }
  const digits = matched.replace(/\D/g, '')
  if (digits.length === 10) {
    return /^0[1-9]\d{8}$/.test(digits)
  }
  if (digits.length === 11) {
    return /^(?:0[5789]0\d{8}|0800\d{7})$/.test(digits)
  }
  return false
}

function isLikelyPersonNameMatch(matched: string): boolean {
  const rawHonorific = matched.match(PERSON_HONORIFIC_RE)?.[0] || ''
  const honorific = rawHonorific.trim()
  const core = matched.slice(0, matched.length - rawHonorific.length).trim()
  if (!core || PERSON_STOPWORDS.has(core)) return false
  if (PERSON_CORE_SUFFIX_STOP_RE.test(core)) return false
  if (
    honorific === '様' &&
    (/(?:前回|従来|上記|下記|今回|毎年|例年|普段|通常|他)同$/.test(core) ||
      /(?:基本|詳細|外部|内部|設計|製品|要件|機能|標準|現行|新規|旧|新|別|特|本|各)仕$/.test(
        core
      ) ||
      /(?:花|縞|水玉|空|雨|雪|星|格子|迷彩|唐草)模$/.test(core))
  ) {
    return false
  }
  if (
    /^(?:部長|課長|社長|専務|係長|常務)$/.test(honorific) &&
    PERSON_ROLE_PREFIX_STOP_RE.test(core)
  ) {
    return false
  }
  return true
}

const LEADING_DEPT_OR_ROLE_TOKEN_RE =
  /(?:部|課|室|係|班|局|省|庁|社|店|会|所|長|役|員|担当|担当者|責任者|承認者|宛|支店|支社|本社|営業所|事業部|本部|センター|窓口|事務局|グループ|チーム)$/

function trimLeadingDeptOrRolePrefix(
  matched: string,
  start: number,
  hasHonorific: boolean
): { text: string; start: number } {
  const rawHonorific = hasHonorific
    ? matched.match(PERSON_HONORIFIC_RE)?.[0] || ''
    : ''
  const core = matched.slice(0, matched.length - rawHonorific.length)
  const spaceMatch = core.match(/^([^\s\u3000]+)([ \t\u3000]+)(.+)$/)
  if (!spaceMatch) return { text: matched, start }
  const [, firstToken, spaces] = spaceMatch
  if (
    LEADING_DEPT_OR_ROLE_TOKEN_RE.test(firstToken) ||
    PERSON_STOPWORDS.has(firstToken) ||
    BARE_PERSON_STOPWORDS.has(firstToken)
  ) {
    const offset = firstToken.length + spaces.length
    return {
      text: matched.slice(offset),
      start: start + offset,
    }
  }
  return { text: matched, start }
}

function collectHonorificPersonMatches(
  text: string,
  regex: RegExp,
  priority: number
): CandidateMatch[] {
  const matches: CandidateMatch[] = []
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`
  const re = new RegExp(regex.source, flags)
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const rawMatched = m[0]
    if (!rawMatched) {
      re.lastIndex += 1
      continue
    }
    const trimmed = trimLeadingDeptOrRolePrefix(rawMatched, m.index, true)
    if (!isLikelyPersonNameMatch(trimmed.text)) continue
    matches.push({
      start: trimmed.start,
      end: trimmed.start + trimmed.text.length,
      original: trimmed.text,
      category: 'personName',
      priority,
    })
  }
  return matches
}

function isLikelyBarePersonName(candidate: string): boolean {
  const core = candidate.trim()
  if (!core) return false
  if (PERSON_STOPWORDS.has(core) || BARE_PERSON_STOPWORDS.has(core)) return false
  if (PERSON_CORE_SUFFIX_STOP_RE.test(core)) return false
  if (BARE_PERSON_NON_NAME_SUFFIX_RE.test(core)) return false
  if (PERSON_ROLE_PREFIX_STOP_RE.test(core)) return false
  const compact = core.replace(/[ \t\u3000・]/g, '')
  if (compact.length < 1) return false
  if (/^[\p{Script=Hiragana}ー]+$/u.test(compact) && compact.length < 2) {
    return false
  }
  return true
}

function collectEmailHeaderPersonMatches(text: string): CandidateMatch[] {
  const matches: CandidateMatch[] = []
  const re = new RegExp(
    EMAIL_HEADER_DISPLAY_NAME_RE.source,
    EMAIL_HEADER_DISPLAY_NAME_RE.flags
  )
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const rawName = (m[1] ?? m[2] ?? '').trim()
    if (!rawName) continue
    if (EMAIL_HEADER_GENERIC_NAME_RE.test(rawName)) continue
    if (EMAIL_HEADER_ORG_INDICATOR_RE.test(rawName)) continue
    if (PERSON_STOPWORDS.has(rawName) || BARE_PERSON_STOPWORDS.has(rawName)) {
      continue
    }
    const colonIdx = m[0].indexOf(':')
    const nameOffset = m[0].indexOf(rawName, colonIdx + 1)
    if (nameOffset < 0) continue
    const start = m.index + nameOffset
    matches.push({
      start,
      end: start + rawName.length,
      original: rawName,
      category: 'personName',
      priority: 62,
    })
  }
  return matches
}

function collectLabelPersonMatches(text: string): CandidateMatch[] {
  const matches: CandidateMatch[] = []
  const re = new RegExp(PERSON_LABEL_RE.source, PERSON_LABEL_RE.flags)
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const rawName = (m[1] || '').trim()
    if (!rawName) continue
    const sepIdx = m[0].search(/[:：]/)
    const nameOffset = m[0].indexOf(rawName, sepIdx + 1)
    if (nameOffset < 0) continue
    const rawStart = m.index + nameOffset
    const trimmed = trimLeadingDeptOrRolePrefix(rawName, rawStart, false)
    const start = trimmed.start
    const end = start + trimmed.text.length
    // 直後に敬称・役職が続く場合は敬称付きルール(priority 60)に委ねる
    if (PERSON_FOLLOWING_HONORIFIC_RE.test(text.slice(end))) continue
    if (!isLikelyBarePersonName(trimmed.text)) continue
    matches.push({
      start,
      end,
      original: trimmed.text,
      category: 'personName',
      priority: 58,
    })
  }
  return matches
}

function collectSelfIntroPersonMatches(
  text: string,
  orgMatches: CandidateMatch[]
): CandidateMatch[] {
  const matches: CandidateMatch[] = []
  const seen = new Set<string>()
  const pushName = (start: number, end: number) => {
    const name = text.slice(start, end)
    if (!isLikelyBarePersonName(name)) return
    const key = `${start}:${end}`
    if (seen.has(key)) return
    seen.add(key)
    matches.push({
      start,
      end,
      original: name,
      category: 'personName',
      priority: 57,
    })
  }

  // 1. 検出済み法人名の直後: 「合同会社ミライ設計の中村です」「株式会社〇〇 営業部の佐藤と申します」
  const afterOrgIntroRe =
    /^(?:[ \t\u3000]?[\p{Script=Han}\p{Script=Katakana}A-Za-z0-9]{1,10}(?:部|課|室|係|チーム|グループ|支店|支社|事業部))?の([\p{Script=Han}々ヶ]{1,4}(?:[ \t\u3000]?[\p{Script=Han}々ヶ]{1,4})?|[\p{Script=Katakana}ー]{2,10}(?:[ \t\u3000・][\p{Script=Katakana}ー]{2,10})?)(?:です|と申します|でございます)(?=[。、.,！!？?\s]|$)/u
  for (const org of orgMatches) {
    const rest = text.slice(org.end)
    const m = rest.match(afterOrgIntroRe)
    if (m && m[1]) {
      const nameOffset = m[0].indexOf('の') + 1
      const start = org.end + nameOffset
      pushName(start, start + m[1].length)
    }
  }

  // 2. 所属句の直後: 「弊社の佐藤です」「営業部の鈴木と申します」
  const deptIntroRe =
    /(?:弊社|当社|[\p{Script=Han}\p{Script=Katakana}]{1,8}(?:部|課|室|チーム|グループ))の([\p{Script=Han}々ヶ]{1,4}(?:[ \t\u3000]?[\p{Script=Han}々ヶ]{1,4})?)(?:です|と申します|でございます)(?=[。、.,！!？?\s]|$)/gu
  let m: RegExpExecArray | null
  while ((m = deptIntroRe.exec(text)) !== null) {
    if (!m[1]) continue
    const noIdx = m[0].lastIndexOf('の')
    const start = m.index + noIdx + 1
    pushName(start, start + m[1].length)
  }

  // 3. 明示的名乗り動詞: 「中村と申します」「佐々木優子と申します」
  const moushimasuRe =
    /(?:^|[\n\r。！？!?\s、,「『（(の])([\p{Script=Han}々ヶ]{1,4}(?:[ \t\u3000]?[\p{Script=Han}々ヶ]{1,4})?|[\p{Script=Katakana}ー]{2,10}(?:[ \t\u3000・][\p{Script=Katakana}ー]{2,10})?)(?:と申します)/gu
  while ((m = moushimasuRe.exec(text)) !== null) {
    if (!m[1]) continue
    const start = m.index + (m[0].length - 'と申します'.length - m[1].length)
    pushName(start, start + m[1].length)
  }

  // 4. 文頭名乗り＋挨拶後続: 「佐々木優子です。よろしくお願いいたします。」
  const sentenceStartIntroRe =
    /(?:^|[\n\r。！？!?])[ \t\u3000]*([\p{Script=Han}々ヶ]{2,5}(?:[ \t\u3000][\p{Script=Han}々ヶ]{1,4})?)(?:です|でございます)(?=[。、.,！!\s]*(?:よろしく|宜しく|お世話|先ほど|先程|ご連絡|ご無沙汰|失礼|はじめまして|初めて|お疲れ様|おつかれさま))/gu
  while ((m = sentenceStartIntroRe.exec(text)) !== null) {
    if (!m[1]) continue
    const nameOffset = m[0].lastIndexOf(m[1])
    if (nameOffset < 0) continue
    const start = m.index + nameOffset
    pushName(start, start + m[1].length)
  }

  return matches
}

function normalizeToken(raw: string): string {
  return raw.replace(/［/g, '[').replace(/］/g, ']').replace(/\\/g, '')
}

function findUnresolvedTokens(text: string): string[] {
  if (!text) return []
  const found = new Set<string>()
  const re = new RegExp(UNRESOLVED_TOKEN_RE.source, UNRESOLVED_TOKEN_RE.flags)
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    found.add(normalizeToken(m[0]))
  }
  return Array.from(found)
}

export function maskPiiText(
  text: string,
  options: MaskOptions = DEFAULT_MASK_OPTIONS,
  existingEntries: MaskEntry[] = []
): MaskResult {
  const countsByCategory: Record<PiiCategory, number> = {
    apiKey: 0,
    email: 0,
    phone: 0,
    postalCode: 0,
    ipv4: 0,
    creditCard: 0,
    myNumber: 0,
    organization: 0,
    personName: 0,
    custom: 0,
  }

  if (!text) {
    return {
      maskedText: '',
      entries: existingEntries.map((e) => ({ ...e, count: 0 })),
      spans: [],
      totalReplacements: 0,
      countsByCategory,
    }
  }

  const candidates: CandidateMatch[] = []
  // 番号系（カード・電話・12桁・郵便番号・IPv4）は全角数字も拾えるよう半角化した写しで探す
  const halfWidthText = toHalfWidthDigitText(text)

  // 1. ユーザー任意カスタム辞書（最優先）
  const customTerms = Array.from(
    new Set(
      (options.customTerms || [])
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length)

  for (const term of customTerms) {
    const re = new RegExp(escapeRegExp(term), 'g')
    candidates.push(...collectPatternMatches(text, re, 'custom', 100))
  }

  // 2. 秘密鍵・APIキー・トークン（既知形式＋KEY=値/JSON秘密値ヒューリスティック）
  if (options.apiKey) {
    candidates.push(
      ...collectPatternMatches(
        text,
        /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]{1,16384}?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
        'apiKey',
        95
      ),
      ...collectPatternMatches(
        text,
        /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
        'apiKey',
        94
      ),
      ...collectPatternMatches(
        text,
        /\b(?:sk-[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|A(?:KIA|SIA)[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{12,})\b/g,
        'apiKey',
        93
      ),
      ...collectPatternMatches(
        text,
        /Bearer\s+[A-Za-z0-9._~+/=-]{16,}/g,
        'apiKey',
        92
      ),
      ...collectPatternMatches(
        text,
        /(?<=Authorization[ \t]*:[ \t]*)Basic\s+[A-Za-z0-9+/=]{12,}/g,
        'apiKey',
        92
      ),
      ...collectKeyValueSecretMatches(text)
    )
  }

  // 3. メールアドレス
  if (options.email) {
    candidates.push(
      ...collectPatternMatches(
        text,
        /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
        'email',
        85
      )
    )
  }

  // 4. クレジットカード番号候補（Luhn検証付きで誤検知抑制・Amex 4-6-5形式対応）
  if (options.creditCard) {
    candidates.push(
      ...collectHalfWidthPatternMatches(
        text,
        halfWidthText,
        /(?<![0-9A-Za-z-])(?:(?:\d{4}[-\s]?){3}\d{1,7}|\d{4}[-\s]\d{6}[-\s]\d{5})(?![0-9A-Za-z-])/g,
        'creditCard',
        82,
        (matched) => passesLuhnCheck(matched.replace(/[-\s]/g, ''))
      )
    )
  }

  // 5. 電話番号（国内固定・携帯・フリーダイヤル・括弧/空白区切り・+81国際表記）
  if (options.phone) {
    candidates.push(
      ...collectHalfWidthPatternMatches(
        text,
        halfWidthText,
        PHONE_PATTERN_RE,
        'phone',
        80,
        isValidJapanesePhone
      )
    )
  }

  // 6. 12桁番号候補（マイナンバー等・スペース区切り16桁IDへの部分一致を防止）
  if (options.myNumber) {
    candidates.push(
      ...collectHalfWidthPatternMatches(
        text,
        halfWidthText,
        /(?<![0-9A-Za-z-])(?<!\d[ \t])\d{4}[-\s]?\d{4}[-\s]?\d{4}(?![0-9A-Za-z-])(?![ \t]\d)/g,
        'myNumber',
        78
      )
    )
  }

  // 7. 郵便番号
  if (options.postalCode) {
    candidates.push(
      ...collectHalfWidthPatternMatches(
        text,
        halfWidthText,
        /(?<![0-9-])(?:〒\s*)?\d{3}-\d{4}(?![0-9-])/g,
        'postalCode',
        75
      )
    )
  }

  // 8. IPv4アドレス
  if (options.ipv4) {
    candidates.push(
      ...collectHalfWidthPatternMatches(
        text,
        halfWidthText,
        /(?<![0-9.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![0-9.])/g,
        'ipv4',
        72
      )
    )
  }

  // 9. 法人名パターン（日本語助詞境界・接頭/接尾対応）
  const orgMatches =
    options.organization || options.personName
      ? collectOrganizationMatches(text)
      : []
  if (options.organization) {
    candidates.push(...orgMatches)
  }

  // 10. 氏名パターン（敬称/役職・ひらがな/半角カナ・メールヘッダ・ラベル・名乗り）
  if (options.personName) {
    candidates.push(
      ...collectEmailHeaderPersonMatches(text),
      ...collectHonorificPersonMatches(text, PERSON_PATTERN_RE, 60),
      ...collectHonorificPersonMatches(text, PERSON_HIRA_PATTERN_RE, 59),
      ...collectLabelPersonMatches(text),
      ...collectSelfIntroPersonMatches(text, orgMatches)
    )
  }

  // 優先度高・開始位置順・長い一致優先で非重複選択
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    if (a.start !== b.start) return a.start - b.start
    return b.end - b.start - (a.end - a.start)
  })

  const accepted: CandidateMatch[] = []
  for (const cand of candidates) {
    const overlaps = accepted.some(
      (ex) => !(cand.end <= ex.start || cand.start >= ex.end)
    )
    if (!overlaps) {
      accepted.push(cand)
    }
  }
  accepted.sort((a, b) => a.start - b.start)

  // 既存辞書を引き継ぎつつ決定論的にトークン採番（元テキストに既存の仮名トークンがあれば衝突回避）
  const existingTokensInText = new Set(findUnresolvedTokens(text))
  const entriesMap = new Map<string, MaskEntry>()
  const nextIndexByCategory: Record<PiiCategory, number> = {
    apiKey: 1,
    email: 1,
    phone: 1,
    postalCode: 1,
    ipv4: 1,
    creditCard: 1,
    myNumber: 1,
    organization: 1,
    personName: 1,
    custom: 1,
  }

  for (const ex of existingEntries) {
    entriesMap.set(`${ex.category}::${ex.original}`, { ...ex, count: 0 })
    const matchNum = ex.token.match(/_(\d+)\]$/)
    if (matchNum) {
      nextIndexByCategory[ex.category] = Math.max(
        nextIndexByCategory[ex.category],
        Number(matchNum[1]) + 1
      )
    }
  }

  let cursor = 0
  const chunks: string[] = []
  const spans: MaskSpan[] = []
  let totalReplacements = 0

  for (const match of accepted) {
    chunks.push(text.slice(cursor, match.start))
    const key = `${match.category}::${match.original}`
    let entry = entriesMap.get(key)
    if (!entry) {
      let idx = nextIndexByCategory[match.category]
      let token = `[${TOKEN_PREFIX[match.category]}_${idx}]`
      while (existingTokensInText.has(token)) {
        idx += 1
        token = `[${TOKEN_PREFIX[match.category]}_${idx}]`
      }
      nextIndexByCategory[match.category] = idx + 1
      entry = {
        token,
        original: match.original,
        category: match.category,
        count: 0,
      }
      entriesMap.set(key, entry)
    }
    entry.count += 1
    countsByCategory[match.category] += 1
    totalReplacements += 1
    spans.push({
      start: match.start,
      end: match.end,
      original: match.original,
      category: match.category,
      token: entry.token,
    })
    chunks.push(entry.token)
    cursor = match.end
  }
  chunks.push(text.slice(cursor))

  return {
    maskedText: chunks.join(''),
    entries: Array.from(entriesMap.values()),
    spans,
    totalReplacements,
    countsByCategory,
  }
}

export function restoreMaskedText(
  aiResponseText: string,
  entries: MaskEntry[]
): RestoreResult {
  if (!aiResponseText) {
    return {
      restoredText: aiResponseText,
      restoredCount: 0,
      unresolvedTokens: [],
    }
  }
  if (entries.length === 0) {
    return {
      restoredText: aiResponseText,
      restoredCount: 0,
      unresolvedTokens: findUnresolvedTokens(aiResponseText),
    }
  }

  const tokenToOriginal = new Map<string, string>()
  for (const entry of entries) {
    tokenToOriginal.set(entry.token, entry.original)
  }

  const tokens = Array.from(tokenToOriginal.keys()).sort(
    (a, b) => b.length - a.length
  )
  if (tokens.length === 0) {
    return {
      restoredText: aiResponseText,
      restoredCount: 0,
      unresolvedTokens: findUnresolvedTokens(aiResponseText),
    }
  }

  // 全角括弧やMarkdownエスケープ（\[PERSON\_1\]）がAI出力に含まれても復元できるようにする
  // 開閉括弧がペアでエスケープされた場合のみ先頭バックスラッシュを消費し、元文の単独バックスラッシュ（\[TOKEN_1]）は保護する
  const tokenPatterns = tokens.map((token) => {
    const exact = token.match(TOKEN_EXACT_RE)
    if (exact) {
      const [, prefix, num] = exact
      const escPrefix = escapeRegExp(prefix)
      return `(?:\\\\\\[${escPrefix}\\\\?_${num}\\\\\\]|\\[${escPrefix}\\\\?_${num}\\]|［${escPrefix}_${num}］)`
    }
    return escapeRegExp(token)
  })

  const pattern = new RegExp(tokenPatterns.join('|'), 'g')
  let restoredCount = 0
  const restoredText = aiResponseText.replace(pattern, (matched) => {
    const normalized = normalizeToken(matched)
    const original = tokenToOriginal.get(matched) ?? tokenToOriginal.get(normalized)
    if (original !== undefined) {
      restoredCount += 1
      return original
    }
    return matched
  })

  return {
    restoredText,
    restoredCount,
    unresolvedTokens: findUnresolvedTokens(restoredText),
  }
}

export interface SplitCustomTermResult {
  validTerms: string[]
  shortTerms: string[]
}

/**
 * カスタムマスク語入力を改行・タブ・半角/全角カンマ・読点で分割し、
 * 2文字以上の有効語と1文字の無効語へ分離・重複排除する（語中のスペースは保持）。
 */
export function splitCustomTermInput(raw: string): SplitCustomTermResult {
  const validTerms: string[] = []
  const shortTerms: string[] = []
  const seenValid = new Set<string>()
  const seenShort = new Set<string>()

  for (const part of String(raw || '').split(/[\r\n,\t、，]+/)) {
    const trimmed = part.trim()
    if (!trimmed) continue
    if (trimmed.length >= 2) {
      if (!seenValid.has(trimmed)) {
        seenValid.add(trimmed)
        validTerms.push(trimmed)
      }
    } else if (!seenShort.has(trimmed)) {
      seenShort.add(trimmed)
      shortTerms.push(trimmed)
    }
  }

  return { validTerms, shortTerms }
}

/**
 * localStorage に保存されたカスタム語データ（新JSON配列形式および旧カンマ/改行区切り生文字列）を
 * 後方互換で安全に復元する。
 */
export function parseStoredCustomTerms(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return []
  const trimmed = raw.trim()

  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        const merged: string[] = []
        const seen = new Set<string>()
        for (const item of parsed) {
          if (typeof item !== 'string') continue
          for (const term of splitCustomTermInput(item).validTerms) {
            if (!seen.has(term)) {
              seen.add(term)
              merged.push(term)
            }
          }
        }
        return merged
      }
    } catch {
      // "[社外秘]案件" のような角括弧始まりの旧テキストは下の分割へフォールバック
    }
  }

  return splitCustomTermInput(trimmed).validTerms
}

export function serializeCustomTerms(terms: string[]): string {
  const clean: string[] = []
  const seen = new Set<string>()
  for (const term of terms) {
    const t = term.trim()
    if (t.length >= 2 && !seen.has(t)) {
      seen.add(t)
      clean.push(t)
    }
  }
  return JSON.stringify(clean)
}


// ---------------------------------------------------------------------------
// ツールページ「実際に試した結果」（ADR-007 §3-2）
// ページの作成時に maskPiiText で計算し、同じ値を単体テストでも固定する。
// ---------------------------------------------------------------------------

export interface PiiMaskTrial {
  id: string
  scene: string
  input: string
  note: string
}

export interface PiiMaskTrialRow extends PiiMaskTrial {
  output: string
  /** 置き換えた語と種類（例: 「090-1234-5678 → 電話番号」） */
  replaced: { original: string; label: string }[]
}

const TRIAL_CATEGORY_LABEL: Record<PiiCategory, string> = {
  apiKey: 'APIキー・秘密の値',
  email: 'メールアドレス',
  phone: '電話番号',
  postalCode: '郵便番号',
  ipv4: 'IPアドレス',
  creditCard: 'カード番号',
  myNumber: '12桁の番号',
  organization: '会社名',
  personName: '人名',
  custom: '追加した語',
}

/** 既定の設定のままで隠せた例 */
export const PII_MASK_COVERED_TRIALS: PiiMaskTrial[] = [
  {
    id: 'mail-signature',
    scene: 'メールの名乗りと連絡先',
    input:
      '株式会社サンプル商事の山田太郎です。折り返しは 090-1234-5678 か yamada@example.co.jp までお願いします。',
    note: '会社名・名乗った名前・電話番号・メールアドレスの4つを置き換えました。AIの回答に [ORG_1] や [PERSON_1] が残っていれば、ステップ3で元の語に戻せます。',
  },
  {
    id: 'fullwidth-numbers',
    scene: '全角で書かれた電話番号と郵便番号',
    input: '電話：０３（１２３４）５６７８　〒１００－０００１ 東京都千代田区',
    note: 'Wordや社内の書式からの貼り付けに多い全角の数字も対象です。2026年12月18日の確認で全角を見落としていたことが分かり、直しました。数字にはさまれた長音記号の「ー」も区切りとして扱います。',
  },
  {
    id: 'config-secrets',
    scene: '設定ファイルのキーと接続文字列',
    input:
      'API_KEY=sk-proj-example1234567890abcdef\nDB_URL=postgres://admin:P@ssw0rd@10.0.3.25:5432/app',
    note: '「API_KEY=」「DB_URL=」のような名前の値は、短すぎる値や「changeme」のような仮の値を除き、丸ごと置き換えます。接続文字列の中のパスワードやIPアドレスも一緒に隠れます。',
  },
  {
    id: 'honorifics',
    scene: '「さん」「部長」の付いた名前',
    input: '田中さんから、鈴木部長に確認してほしいとのことです。',
    note: '敬称や役職の付いた名前は、敬称ごと置き換えます。同じ人が何度出てきても同じ記号になるので、AIが話の筋を取り違えません。',
  },
]

/** 既定の設定では隠れない・隠しすぎる例（貼る前に自分で確かめる所） */
export const PII_MASK_LIMIT_TRIALS: PiiMaskTrial[] = [
  {
    id: 'bare-surname',
    scene: '敬称の付かない名字',
    input: '社長の高橋から：明日の会議は中止',
    note: '「高橋」のように敬称も「担当：」などの見出しも無い名字は、ふつうの言葉と区別できないため残ります。「追加でマスクしたい言葉」に登録すると確実に隠せます。',
  },
  {
    id: 'street-address',
    scene: '番地まで書いた住所',
    input: '〒100-0001 東京都千代田区千代田1-1 第一ビル3F',
    note: '隠れるのは郵便番号だけで、住所は残ります。個人の自宅住所を含む文章は、住所の部分を消してから貼ってください。',
  },
  {
    id: 'english-names',
    scene: '英語の人名と社名',
    input: 'Thanks, John Smith from Acme Inc.',
    note: '英語の名前は「担当: John Smith」のように見出しが付いたときだけ対象です。英文のメールは、名前を「追加でマスクしたい言葉」に登録してください。',
  },
  {
    id: 'version-number',
    scene: 'IPアドレスと同じ形の番号（隠しすぎ）',
    input: 'バージョン 10.2.3.4 をリリース',
    note: '数字4つを点でつないだ形はIPアドレスとして置き換えます。困るときは「IPv4アドレス」のチェックを外すか、AIの回答を復元すれば元に戻ります。',
  },
]

export function buildPiiMaskTrialRows(
  trials: PiiMaskTrial[],
  options: MaskOptions = DEFAULT_MASK_OPTIONS
): PiiMaskTrialRow[] {
  return trials.map((trial) => {
    const result = maskPiiText(trial.input, options)
    return {
      ...trial,
      output: result.maskedText,
      replaced: result.spans.map((s) => ({
        original: s.original,
        label: TRIAL_CATEGORY_LABEL[s.category],
      })),
    }
  })
}
