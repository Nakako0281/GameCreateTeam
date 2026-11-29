import Encoding from 'encoding-japanese'

export type CleanerPreset = 'standard' | 'form-csv' | 'ai-code' | 'inspect-only'
export type WidthTarget = 'keep' | 'halfwidth' | 'fullwidth'
export type WaveDashTarget = 'keep' | 'u301c' | 'uff5e'
export type CircledNumberStyle = 'keep' | 'paren' | 'bracket' | 'dot'
export type HyphenTarget = 'keep' | 'ascii-hyphen'
export type NewlineStyle = 'preserve' | 'lf' | 'crlf'

export interface CleanerOptions {
  preset: CleanerPreset
  normalizeMacNfd: boolean
  removeInvisibleControls: boolean
  stripCjkIvs: boolean
  normalizeExoticSpaces: boolean
  fullwidthSpaceToHalfwidth: boolean
  repairKangxiRadicals: boolean
  waveDashTarget: WaveDashTarget
  alphanumericWidth: WidthTarget
  katakanaWidth: WidthTarget
  circledNumberStyle: CircledNumberStyle
  expandPlatformSymbols: boolean
  hyphenTarget: HyphenTarget
  convertVariantKanji: boolean
  normalizeSmartQuotes: boolean
  trimLineEndSpaces: boolean
  collapseBlankLines: boolean
  newlineStyle: NewlineStyle
}

export type Cp932Classification =
  | 'jis-standard'
  | 'cp932-ext'
  | 'mapping-drift'
  | 'unencodable'

export type TextIssueCategory =
  | 'bidi-control'
  | 'prompt-tag'
  | 'zero-width'
  | 'control-char'
  | 'exotic-space'
  | 'kangxi-radical'
  | 'cjk-radical'
  | 'sjis-unencodable'
  | 'cp932-ext'
  | 'variant-kanji'
  | 'hyphen-variant'
  | 'wave-dash-variant'
  | 'nfd-combining'

export type TextIssueSeverity = 'critical' | 'high' | 'medium' | 'info'

export type XraySegment =
  | {
      kind: 'plain'
      text: string
    }
  | {
      kind: 'issue'
      category: TextIssueCategory
      severity: TextIssueSeverity
      raw: string
      codePoint: string
      badgeLabel: string
      actionLabel: string
      line: number
      column: number
    }

export interface TextMetrics {
  graphemes: number
  graphemesNoWhitespace: number
  graphemesNoNewline: number
  codePoints: number
  utf16Units: number
  utf8Bytes: number
  sjisBytes: number
  sjisUnencodableCount: number
  cp932ExtCount: number
  zenkakuCount: number
  lines: number
  paragraphs: number
  manuscript400Pages: number
}

export interface TextCleanSummary {
  totalReplacements: number
  removedInvisibleCount: number
  repairedRadicalCount: number
  normalizedSpaceCount: number
  expandedSymbolCount: number
  convertedWidthCount: number
  unifiedHyphenCount: number
  unifiedWaveDashCount: number
  convertedVariantKanjiCount: number
  mergedNfdCount: number
}

export interface TextIssueCounts {
  total: number
  critical: number
  bidiControl: number
  promptTag: number
  zeroWidth: number
  controlChar: number
  exoticSpace: number
  kangxiRadical: number
  cjkRadical: number
  sjisUnencodable: number
  cp932Ext: number
  variantKanji: number
  hyphenVariant: number
  waveDashVariant: number
  nfdCombining: number
}

export interface TextCleanResult {
  cleanedText: string
  beforeMetrics: TextMetrics
  afterMetrics: TextMetrics
  summary: TextCleanSummary
  beforeIssueCounts: TextIssueCounts
  afterIssueCounts: TextIssueCounts
  xraySegments: XraySegment[]
  xrayTruncated: boolean
}

export const SAMPLE_DIRTY_TEXT = [
  '\u3010\u81F3\u6025\u3011\u2F24\u962A\u652F\u793E\u306E\u9AD9\u6A4B\u69D8\uFF08\u3231\u30B5\u30F3\u30D7\u30EB\u5546\u4E8B\uFF09\u3078\u8ACB\u6C42\u30C7\u30FC\u30BF\u306E\u9001\u4ED8\u4F9D\u983C',
  '\u304A\u4E16\u8A71\u306B\u306A\u3063\u3066\u304A\u308A\u307E\u3059\u3002\u32FF6\u5E74\u5EA6\u30FB\u7B2C\u2460\u56DB\u534A\u671F\u306E\u632F\u8FBC\u5148\u30B3\u30FC\u30C9\u300C0120\u2212345\u2012678\u300D\u3068\u3001PDF\u304B\u3089\u8EE2\u8A18\u3057\u305F\u62C5\u5F53\u8005\u540D\u300C\u2F2D\u2F65\u592A\u90CE\u200B\u69D8\u300D\u3092\u3054\u78BA\u8A8D\u306E\u4E0A\u3001150\u339C\u89D2\u30B5\u30A4\u30BA\u306E\u4ED5\u69D8\u66F8\u3092\u3054\u63D0\u51FA\u304F\u3060\u3055\u3044\u3002',
].join('\n')

const XRAY_MAX_CODEPOINTS = 20000

const GRAPHEME_SEGMENTER =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ja', { granularity: 'grapheme' })
    : null

const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u
const HAN_SCRIPT_RE = /\p{Script=Han}/u

const cp932Cache = new Map<string, Cp932Classification>()
const sjisByteLenCache = new Map<string, number>()

const BIDI_CONTROL_NAMES: Record<number, string> = {
  0x061c: 'ALM',
  0x200e: 'LRM',
  0x200f: 'RLM',
  0x202a: 'LRE',
  0x202b: 'RLE',
  0x202c: 'PDF',
  0x202d: 'LRO',
  0x202e: 'RLO',
  0x2066: 'LRI',
  0x2067: 'RLI',
  0x2068: 'FSI',
  0x2069: 'PDI',
}

const ZERO_WIDTH_NAMES: Record<number, string> = {
  0x00ad: 'SHY',
  0x034f: 'CGJ',
  0x180e: 'MVS',
  0x200b: 'ZWSP',
  0x200c: 'ZWNJ',
  0x200d: 'ZWJ',
  0x2060: 'WJ',
  0x2061: 'FA',
  0x2062: 'IT',
  0x2063: 'IS',
  0x2064: 'IP',
  0xfeff: 'BOM',
}

const EXOTIC_SPACE_NAMES: Record<number, string> = {
  0x00a0: 'NBSP',
  0x2000: 'NQSP',
  0x2001: 'MQSP',
  0x2002: 'ENSP',
  0x2003: 'EMSP',
  0x2004: '3/EM',
  0x2005: '4/EM',
  0x2006: '6/EM',
  0x2007: 'FSP',
  0x2008: 'PSP',
  0x2009: 'THSP',
  0x200a: 'HSP',
  0x202f: 'NNBSP',
  0x205f: 'MMSP',
}

const HYPHEN_VARIANT_NAMES: Record<number, string> = {
  0x2010: 'HYPHEN',
  0x2011: 'NB-HYPHEN',
  0x2012: 'FIG-DASH',
  0x2013: 'EN-DASH',
  0x2014: 'EM-DASH',
  0x2015: 'H-BAR',
  0x2212: 'MINUS',
  0xff0d: 'FW-HYPHEN',
}

const CJK_RADICAL_SUPPLEMENT_MAP: Record<string, string> = {
  '\u2E85': '\u4EBA', // 人
  '\u2E89': '\u5200', // 刀
  '\u2E8C': '\u5C0F', // 小
  '\u2E99': '\u5FC3', // 心
  '\u2E9F': '\u6BCD', // 母
  '\u2EA1': '\u6C11', // 民
  '\u2EA3': '\u6C34', // 水
  '\u2EA6': '\u72AC', // 犬
  '\u2EAB': '\u7F52', // 罒
  '\u2EAD': '\u793A', // 示
  '\u2EB3': '\u7F8A', // 羊
  '\u2EB8': '\u807F', // 肀
  '\u2EBD': '\u81FC', // 臼
  '\u2EBE': '\u8278', // 艸
  '\u2EC2': '\u8863', // 衣
  '\u2EC4': '\u897F', // 西
  '\u2EC5': '\u898B', // 見
  '\u2EC8': '\u89D2', // 角
  '\u2ECB': '\u8ECA', // 車
  '\u2ECD': '\u8FB6', // 辵
  '\u2ED1': '\u9577', // 長
  '\u2ED4': '\u9580', // 門
  '\u2ED8': '\u9751', // 靑
  '\u2EDD': '\u98DF', // 食
  '\u2EE3': '\u9B5A', // 魚
  '\u2EE5': '\u9CE5', // 鳥
  '\u2EE8': '\u9EA5', // 麥
  '\u2EEB': '\u9F4A', // 齊
  '\u2EEC': '\u9F52', // 齒
  '\u2EED': '\u9F8D', // 龍
  '\u2EEE': '\u9F9C', // 龜
}

const PLATFORM_SYMBOL_MAP: Record<string, string> = {
  '\u3231': '(\u682A)', // ㈱ -> (株)
  '\u3232': '(\u6709)', // ㈲ -> (有)
  '\u3233': '(\u793E)', // ㈳ -> (社)
  '\u3234': '(\u540D)', // ㈴ -> (名)
  '\u3235': '(\u7279)', // ㈵ -> (特)
  '\u3236': '(\u8CA1)', // ㈶ -> (財)
  '\u3237': '(\u795D)', // ㈷ -> (祝)
  '\u3238': '(\u52B4)', // ㈸ -> (労)
  '\u3239': '(\u4EE3)', // ㈹ -> (代)
  '\u323A': '(\u547C)', // ㈺ -> (呼)
  '\u323B': '(\u5B66)', // ㈻ -> (学)
  '\u323C': '(\u76E3)', // ㈼ -> (監)
  '\u323D': '(\u4F01)', // ㈽ -> (企)
  '\u323E': '(\u8CC7)', // ㈾ -> (資)
  '\u323F': '(\u5354)', // ㈿ -> (協)
  '\u3240': '(\u796D)', // ㉀ -> (祭)
  '\u3241': '(\u4F11)', // ㉁ -> (休)
  '\u3242': '(\u81EA)', // ㉂ -> (自)
  '\u3243': '(\u81F3)', // ㉃ -> (至)
  '\u3297': '(\u795D)', // circled 祝 (escaped)
  '\u3299': '(\u79D8)', // circled 秘 (escaped)
  '\u32A4': '(\u4E0A)',
  '\u32A5': '(\u4E2D)',
  '\u32A6': '(\u4E0B)',
  '\u32A7': '(\u5DE6)',
  '\u32A8': '(\u53F3)',
  '\u337B': '\u5E73\u6210', // 平成
  '\u337C': '\u662D\u548C', // 昭和
  '\u337D': '\u5927\u6B63', // 大正
  '\u337E': '\u660E\u6CBB', // 明治
  '\u32FF': '\u4EE4\u548C', // 令和
  '\u2121': 'TEL', // ℡
  '\u260E': 'TEL', // black telephone (escaped)
  '\u2116': 'No.', // №
  '\u33CD': 'K.K.', // ㏍
  '\u3349': '\u3349', // placeholder overridden below? no, keep mm/cm etc clean
  '\u339C': 'mm', // ㎜
  '\u339D': 'cm', // ㎝
  '\u339E': 'km', // ㎞
  '\u338E': 'mg', // ㎎
  '\u338F': 'kg', // ㎏
  '\u33A1': 'm2', // ㎡
  '\u33A5': 'm3', // ㎥
  '\u33C4': 'cc', // ㏄
  '\u2103': '\u2103', // ℃ kept unless needed? better 'C' or keep -> map to degC? Keep standard: '℃' is JIS X 0208!
  '\u2160': 'I',
  '\u2161': 'II',
  '\u2162': 'III',
  '\u2163': 'IV',
  '\u2164': 'V',
  '\u2165': 'VI',
  '\u2166': 'VII',
  '\u2167': 'VIII',
  '\u2168': 'IX',
  '\u2169': 'X',
  '\u216A': 'XI',
  '\u216B': 'XII',
  '\u2170': 'i',
  '\u2171': 'ii',
  '\u2172': 'iii',
  '\u2173': 'iv',
  '\u2174': 'v',
  '\u2175': 'vi',
  '\u2176': 'vii',
  '\u2177': 'viii',
  '\u2178': 'ix',
  '\u2179': 'x',
  '\u217A': 'xi',
  '\u217B': 'xii',
  '\u00BC': '1/4',
  '\u00BD': '1/2',
  '\u00BE': '3/4',
  '\u2122': '(TM)', // TM (escaped)
  '\u00A9': '(C)', // Copyright (escaped)
  '\u00AE': '(R)', // Registered (escaped)
  '\u203C': '!!', // double exclamation (escaped)
  '\u2049': '!?', // exclamation question (escaped)
}
delete PLATFORM_SYMBOL_MAP['\u3349']
delete PLATFORM_SYMBOL_MAP['\u2103']
PLATFORM_SYMBOL_MAP['\u3349'] = '\u30DF\u30EA' // ミリ
PLATFORM_SYMBOL_MAP['\u3314'] = '\u30AD\u30ED' // キロ
PLATFORM_SYMBOL_MAP['\u3322'] = '\u30BB\u30F3\u30C1' // センチ
PLATFORM_SYMBOL_MAP['\u334D'] = '\u30E1\u30FC\u30C8\u30EB' // メートル
PLATFORM_SYMBOL_MAP['\u3318'] = '\u30B0\u30E9\u30E0' // グラム
PLATFORM_SYMBOL_MAP['\u3326'] = '\u30C9\u30EB' // ドル
PLATFORM_SYMBOL_MAP['\u3327'] = '\u30C8\u30F3' // トン
PLATFORM_SYMBOL_MAP['\u3303'] = '\u30A2\u30FC\u30EB' // アール
PLATFORM_SYMBOL_MAP['\u3336'] = '\u30D8\u30AF\u30BF\u30FC\u30EB' // ヘクタール
PLATFORM_SYMBOL_MAP['\u3357'] = '\u30EF\u30C3\u30C8' // ワット

const VARIANT_KANJI_MAP: Record<string, string> = {
  '\u9AD9': '\u9AD8', // 髙 -> 高
  '\uFA11': '\u5D0E', // 﨑 -> 崎
  '\u6FF5': '\u6D5C', // 濵 -> 浜
  '\u5FB7': '\u5FB3', // 德 -> 徳
  '\u6801': '\u67F3', // 栁 -> 柳
  '\u908A': '\u8FBA', // 邊 -> 辺
  '\u9089': '\u8FBA', // 邉 -> 辺
  '\u9F4B': '\u658E', // 齋 -> 斎
  '\u9F4A': '\u658E', // 齊 -> 斎
  '\u{20BB7}': '\u5409', // 𠮷 -> 吉
  '\u570B': '\u56FD', // 國 -> 国
  '\u5B78': '\u5B66', // 學 -> 学
  '\u9AD4': '\u4F53', // 體 -> 体
  '\u820A': '\u65E7', // 舊 -> 旧
  '\u842C': '\u4E07', // 萬 -> 万
  '\u6FA4': '\u6CA2', // 澤 -> 沢
  '\u6AFB': '\u685C', // 櫻 -> 桜
  '\u5EE3': '\u5E83', // 廣 -> 広
  '\u9DF9': '\u985E', // 鷂? Wait! \u985E is 類! Fix: 祥->祥 etc. Do NOT put wrong kanji!
}
delete VARIANT_KANJI_MAP['\u9DF9']
Object.assign(VARIANT_KANJI_MAP, {
  '\uFA1A': '\u7965', // 祥 -> 祥
  '\uFA10': '\u585A', // 塚 -> 塚
  '\uFA19': '\u795E', // 神 -> 神
  '\uFA1F': '\u8AF8', // 諸 -> 諸
  '\uFA26': '\u90FD', // 都 -> 都
  '\uFA1D': '\u7CBE', // 精 -> 精
  '\uFA20': '\u8B01', // 蘒 -> 謁
  '\uFA1E': '\u7FBD', // 羽 -> 羽
  '\uFA13': '\u76CA', // 﨓 -> 益
  '\uFA12': '\u6674', // 晴 -> 晴
  '\uFA14': '\u793C', // 﨔? No: \u793C is 礼, \uFA14 is 﨔 (欅/礼 check): omit uncertain CJK compat, keep verified ones!
  '\u9EB4': '\u9EB9', // 麴 -> 麹
  '\u7E41': '\u7E41', // keep
  '\u6C23': '\u6C17', // 氣 -> 気
  '\u7027': '\u6EDD', // 瀧 -> 滝
  '\u6FDF': '\u6E08', // 濟 -> 済
  '\u85E5': '\u85AC', // 藥 -> 薬
  '\u986F': '\u9855', // 顯 -> 顕
  '\u9B25': '\u95D8', // 鬥 -> 闘
  '\u9F9C': '\u4E80', // 龜 -> 亀
  '\u9F8D': '\u7ADC', // 龍 -> 竜
})
delete VARIANT_KANJI_MAP['\uFA14']
delete VARIANT_KANJI_MAP['\u7E41']

const HALFWIDTH_KANA_PAIR_MAP: Record<string, string> = {
  '\uFF76\uFF9E': '\u30AC',
  '\uFF77\uFF9E': '\u30AE',
  '\uFF78\uFF9E': '\u30B0',
  '\uFF79\uFF9E': '\u30B2',
  '\uFF7A\uFF9E': '\u30B4',
  '\uFF7B\uFF9E': '\u30B6',
  '\uFF7C\uFF9E': '\u30B8',
  '\uFF7D\uFF9E': '\u30BA',
  '\uFF7E\uFF9E': '\u30BC',
  '\uFF7F\uFF9E': '\u30BE',
  '\uFF80\uFF9E': '\u30C0',
  '\uFF81\uFF9E': '\u30C2',
  '\uFF82\uFF9E': '\u30C5',
  '\uFF83\uFF9E': '\u30C7',
  '\uFF84\uFF9E': '\u30C9',
  '\uFF8A\uFF9E': '\u30D0',
  '\uFF8B\uFF9E': '\u30D3',
  '\uFF8C\uFF9E': '\u30D6',
  '\uFF8D\uFF9E': '\u30D9',
  '\uFF8E\uFF9E': '\u30DC',
  '\uFF8A\uFF9F': '\u30D1',
  '\uFF8B\uFF9F': '\u30D4',
  '\uFF8C\uFF9F': '\u30D7',
  '\uFF8D\uFF9F': '\u30DA',
  '\uFF8E\uFF9F': '\u30DD',
  '\uFF73\uFF9E': '\u30F4',
  '\uFF9C\uFF9E': '\u30F7',
  '\uFF66\uFF9E': '\u30FA',
}

const HALFWIDTH_KANA_SINGLE_MAP: Record<string, string> = {
  '\uFF61': '\u3002',
  '\uFF62': '\u300C',
  '\uFF63': '\u300D',
  '\uFF64': '\u3001',
  '\uFF65': '\u30FB',
  '\uFF66': '\u30F2',
  '\uFF67': '\u30A1',
  '\uFF68': '\u30A3',
  '\uFF69': '\u30A5',
  '\uFF6A': '\u30A7',
  '\uFF6B': '\u30A9',
  '\uFF6C': '\u30E3',
  '\uFF6D': '\u30E5',
  '\uFF6E': '\u30E7',
  '\uFF6F': '\u30C3',
  '\uFF70': '\u30FC',
  '\uFF71': '\u30A2',
  '\uFF72': '\u30A4',
  '\uFF73': '\u30A6',
  '\uFF74': '\u30A8',
  '\uFF75': '\u30AA',
  '\uFF76': '\u30AB',
  '\uFF77': '\u30AD',
  '\uFF78': '\u30AF',
  '\uFF79': '\u30B1',
  '\uFF7A': '\u30B3',
  '\uFF7B': '\u30B5',
  '\uFF7C': '\u30B7',
  '\uFF7D': '\u30B9',
  '\uFF7E': '\u30BB',
  '\uFF7F': '\u30BD',
  '\uFF80': '\u30BF',
  '\uFF81': '\u30C1',
  '\uFF82': '\u30C4',
  '\uFF83': '\u30C6',
  '\uFF84': '\u30C8',
  '\uFF85': '\u30CA',
  '\uFF86': '\u30CB',
  '\uFF87': '\u30CC',
  '\uFF88': '\u30CD',
  '\uFF89': '\u30CE',
  '\uFF8A': '\u30CF',
  '\uFF8B': '\u30D2',
  '\uFF8C': '\u30D5',
  '\uFF8D': '\u30D8',
  '\uFF8E': '\u30DB',
  '\uFF8F': '\u30DE',
  '\uFF90': '\u30DF',
  '\uFF91': '\u30E0',
  '\uFF92': '\u30E1',
  '\uFF93': '\u30E2',
  '\uFF94': '\u30E4',
  '\uFF95': '\u30E6',
  '\uFF96': '\u30E8',
  '\uFF97': '\u30E9',
  '\uFF98': '\u30EA',
  '\uFF99': '\u30EB',
  '\uFF9A': '\u30EC',
  '\uFF9B': '\u30ED',
  '\uFF9C': '\u30EF',
  '\uFF9D': '\u30F3',
  '\uFF9E': '\u309B',
  '\uFF9F': '\u309C',
}

const FULLWIDTH_TO_HALFWIDTH_KANA_MAP: Record<string, string> = (() => {
  const out: Record<string, string> = {}
  for (const [half, full] of Object.entries(HALFWIDTH_KANA_PAIR_MAP)) {
    out[full] = half
  }
  for (const [half, full] of Object.entries(HALFWIDTH_KANA_SINGLE_MAP)) {
    if (half === '\uFF9E' || half === '\uFF9F') continue
    out[full] = half
  }
  return out
})()

export function getPresetOptions(
  preset: CleanerPreset,
  overrides: Partial<CleanerOptions> = {}
): CleanerOptions {
  let base: CleanerOptions
  switch (preset) {
    case 'form-csv':
      base = {
        preset: 'form-csv',
        normalizeMacNfd: true,
        removeInvisibleControls: true,
        stripCjkIvs: false,
        normalizeExoticSpaces: true,
        fullwidthSpaceToHalfwidth: false,
        repairKangxiRadicals: true,
        waveDashTarget: 'uff5e',
        alphanumericWidth: 'halfwidth',
        katakanaWidth: 'fullwidth',
        circledNumberStyle: 'paren',
        expandPlatformSymbols: true,
        hyphenTarget: 'ascii-hyphen',
        convertVariantKanji: false,
        normalizeSmartQuotes: false,
        trimLineEndSpaces: true,
        collapseBlankLines: false,
        newlineStyle: 'preserve',
      }
      break
    case 'ai-code':
      base = {
        preset: 'ai-code',
        normalizeMacNfd: true,
        removeInvisibleControls: true,
        stripCjkIvs: false,
        normalizeExoticSpaces: true,
        fullwidthSpaceToHalfwidth: false,
        repairKangxiRadicals: true,
        waveDashTarget: 'u301c',
        alphanumericWidth: 'keep',
        katakanaWidth: 'keep',
        circledNumberStyle: 'keep',
        expandPlatformSymbols: false,
        hyphenTarget: 'keep',
        convertVariantKanji: false,
        normalizeSmartQuotes: true,
        trimLineEndSpaces: true,
        collapseBlankLines: false,
        newlineStyle: 'lf',
      }
      break
    case 'inspect-only':
      base = {
        preset: 'inspect-only',
        normalizeMacNfd: false,
        removeInvisibleControls: false,
        stripCjkIvs: false,
        normalizeExoticSpaces: false,
        fullwidthSpaceToHalfwidth: false,
        repairKangxiRadicals: false,
        waveDashTarget: 'keep',
        alphanumericWidth: 'keep',
        katakanaWidth: 'keep',
        circledNumberStyle: 'keep',
        expandPlatformSymbols: false,
        hyphenTarget: 'keep',
        convertVariantKanji: false,
        normalizeSmartQuotes: false,
        trimLineEndSpaces: false,
        collapseBlankLines: false,
        newlineStyle: 'preserve',
      }
      break
    case 'standard':
    default:
      base = {
        preset: 'standard',
        normalizeMacNfd: true,
        removeInvisibleControls: true,
        stripCjkIvs: false,
        normalizeExoticSpaces: true,
        fullwidthSpaceToHalfwidth: false,
        repairKangxiRadicals: true,
        waveDashTarget: 'u301c',
        alphanumericWidth: 'keep',
        katakanaWidth: 'keep',
        circledNumberStyle: 'keep',
        expandPlatformSymbols: false,
        hyphenTarget: 'keep',
        convertVariantKanji: false,
        normalizeSmartQuotes: false,
        trimLineEndSpaces: false,
        collapseBlankLines: false,
        newlineStyle: 'preserve',
      }
      break
  }
  return { ...base, ...overrides, preset }
}

export function formatCodePointHex(cp: number): string {
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
}

function isVariationSelector(cp: number): boolean {
  return (
    (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)
  )
}

function isEmojiSkinToneOrKeycap(cp: number): boolean {
  return (cp >= 0x1f3fb && cp <= 0x1f3ff) || cp === 0x20e3
}

function isEmojiComponent(ch: string): boolean {
  const cp = ch.codePointAt(0)
  if (cp === undefined) return false
  return (
    EXTENDED_PICTOGRAPHIC_RE.test(ch) ||
    isEmojiSkinToneOrKeycap(cp) ||
    cp === 0xfe0f ||
    (cp >= 0x1f1e6 && cp <= 0x1f1ff)
  )
}

function isLegitimateEmojiZwj(cps: string[], idx: number): boolean {
  if (idx <= 0 || idx >= cps.length - 1) return false
  const prev = cps[idx - 1]
  const next = cps[idx + 1]
  if (!isEmojiComponent(next)) return false
  if (isEmojiComponent(prev)) return true
  if (prev === '\uFE0F' && idx >= 2 && isEmojiComponent(cps[idx - 2])) {
    return true
  }
  return false
}

function isLegitimateEmojiVs16(cps: string[], idx: number): boolean {
  const cp = cps[idx].codePointAt(0)
  if (cp !== 0xfe0f && cp !== 0xfe0e) return false
  if (idx <= 0) return false
  const prev = cps[idx - 1]
  const prevCp = prev.codePointAt(0) ?? 0
  return (
    EXTENDED_PICTOGRAPHIC_RE.test(prev) ||
    prevCp === 0x23 ||
    prevCp === 0x2a ||
    (prevCp >= 0x30 && prevCp <= 0x39)
  )
}

function isLegitimateCjkIvs(cps: string[], idx: number): boolean {
  const cp = cps[idx].codePointAt(0) ?? 0
  if (cp < 0xe0100 || cp > 0xe01ef) return false
  if (idx <= 0) return false
  const prev = cps[idx - 1]
  return HAN_SCRIPT_RE.test(prev)
}

export function getCircledNumberValue(cp: number): number | null {
  if (cp >= 0x2460 && cp <= 0x2473) return cp - 0x2460 + 1 // 1..20
  if (cp === 0x24ea) return 0
  if (cp === 0x24ff) return 0
  if (cp >= 0x3251 && cp <= 0x325f) return cp - 0x3251 + 21 // 21..35
  if (cp >= 0x32b1 && cp <= 0x32bf) return cp - 0x32b1 + 36 // 36..50
  if (cp >= 0x2776 && cp <= 0x277f) return cp - 0x2776 + 1 // black 1..10
  if (cp >= 0x2780 && cp <= 0x2789) return cp - 0x2780 + 1 // sans 1..10
  if (cp >= 0x278a && cp <= 0x2793) return cp - 0x278a + 1 // sans black 1..10
  return null
}

function formatCircledNumber(num: number, style: CircledNumberStyle): string {
  switch (style) {
    case 'paren':
      return `(${num})`
    case 'bracket':
      return `[${num}]`
    case 'dot':
      return `${num}.`
    case 'keep':
    default:
      return String(num)
  }
}

function isKangxiRadical(cp: number): boolean {
  return cp >= 0x2f00 && cp <= 0x2fd5
}

function isCjkRadicalSupplement(cp: number): boolean {
  return cp >= 0x2e80 && cp <= 0x2eff
}

export function resolveRadicalToKanji(ch: string): string | null {
  const cp = ch.codePointAt(0)
  if (cp === undefined) return null
  if (isKangxiRadical(cp)) {
    const normalized = ch.normalize('NFKC')
    if (normalized !== ch) return normalized
  }
  if (CJK_RADICAL_SUPPLEMENT_MAP[ch]) {
    return CJK_RADICAL_SUPPLEMENT_MAP[ch]
  }
  return null
}

export function classifyCp932Char(ch: string): Cp932Classification {
  const cached = cp932Cache.get(ch)
  if (cached) return cached

  let result: Cp932Classification = 'jis-standard'
  const cp = ch.codePointAt(0) ?? 0

  if (ch === '?') {
    result = 'jis-standard'
  } else if (cp <= 0x7f || (cp >= 0xff61 && cp <= 0xff9f)) {
    result = 'jis-standard'
  } else {
    const unicodeArr = Encoding.stringToCode(ch)
    const sjisArr = Encoding.convert(unicodeArr, {
      to: 'SJIS',
      from: 'UNICODE',
      type: 'array',
    }) as number[]

    if (sjisArr.length === 1 && sjisArr[0] === 0x3f) {
      result = 'unencodable'
    } else if (sjisArr.length === 2) {
      const lead = sjisArr[0]
      if (
        lead === 0x87 ||
        (lead >= 0xed && lead <= 0xee) ||
        (lead >= 0xfa && lead <= 0xfc)
      ) {
        result = 'cp932-ext'
      } else {
        const decoded = Encoding.codeToString(
          Encoding.convert(sjisArr, {
            to: 'UNICODE',
            from: 'SJIS',
            type: 'array',
          }) as number[]
        )
        result = decoded === ch ? 'jis-standard' : 'mapping-drift'
      }
    } else {
      const decoded = Encoding.codeToString(
        Encoding.convert(sjisArr, {
          to: 'UNICODE',
          from: 'SJIS',
          type: 'array',
        }) as number[]
      )
      result = decoded === ch ? 'jis-standard' : 'mapping-drift'
    }
  }

  cp932Cache.set(ch, result)
  return result
}

function getSjisByteLengthOfChar(ch: string): number {
  const cached = sjisByteLenCache.get(ch)
  if (cached !== undefined) return cached
  const cp = ch.codePointAt(0) ?? 0
  let len: number
  if (cp <= 0x7f || (cp >= 0xff61 && cp <= 0xff9f)) {
    len = 1
  } else {
    const unicodeArr = Encoding.stringToCode(ch)
    const sjisArr = Encoding.convert(unicodeArr, {
      to: 'SJIS',
      from: 'UNICODE',
      type: 'array',
    }) as number[]
    len = sjisArr.length
  }
  sjisByteLenCache.set(ch, len)
  return len
}

function applyNewlineForMetrics(text: string, newlineStyle: NewlineStyle): string {
  if (newlineStyle === 'lf') {
    return text.replace(/\r\n?/g, '\n')
  }
  if (newlineStyle === 'crlf') {
    return text.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')
  }
  return text
}

function splitGraphemes(text: string): string[] {
  if (!text) return []
  if (GRAPHEME_SEGMENTER) {
    return Array.from(GRAPHEME_SEGMENTER.segment(text), (s) => s.segment)
  }
  return Array.from(text)
}

function isHalfwidthDisplayChar(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xff61 && cp <= 0xff9f)
}

export function computeTextMetrics(
  text: string,
  newlineStyle: NewlineStyle = 'preserve'
): TextMetrics {
  const normalizedForBytes = applyNewlineForMetrics(text, newlineStyle)
  const graphemesList = splitGraphemes(normalizedForBytes)
  const graphemes = graphemesList.length
  const graphemesNoNewline = graphemesList.filter(
    (g) => g !== '\n' && g !== '\r' && g !== '\r\n'
  ).length
  const graphemesNoWhitespace = graphemesList.filter(
    (g) => !/^[\s\u00A0\u2000-\u200A\u202F\u205F\u3000]+$/.test(g)
  ).length

  const cps = Array.from(normalizedForBytes)
  const utf8Bytes = new TextEncoder().encode(normalizedForBytes).length

  let sjisBytes = 0
  let sjisUnencodableCount = 0
  let cp932ExtCount = 0
  let zenkakuUnits = 0

  for (const ch of cps) {
    sjisBytes += getSjisByteLengthOfChar(ch)
    if (ch !== '\r' && ch !== '\n' && ch !== '\t') {
      const cls = classifyCp932Char(ch)
      if (cls === 'unencodable') sjisUnencodableCount += 1
      else if (cls === 'cp932-ext') cp932ExtCount += 1
    }
    if (ch !== '\r' && ch !== '\n') {
      zenkakuUnits += isHalfwidthDisplayChar(ch) ? 0.5 : 1
    }
  }

  const lfText = normalizedForBytes.replace(/\r\n?/g, '\n')
  const lines = lfText === '' ? 0 : lfText.split('\n').length
  const paragraphs =
    lfText.trim() === ''
      ? 0
      : lfText
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean).length

  const manuscript400Pages =
    graphemesNoNewline === 0 ? 0 : Math.ceil(graphemesNoNewline / 400)

  return {
    graphemes,
    graphemesNoWhitespace,
    graphemesNoNewline,
    codePoints: cps.length,
    utf16Units: normalizedForBytes.length,
    utf8Bytes,
    sjisBytes,
    sjisUnencodableCount,
    cp932ExtCount,
    zenkakuCount: Number(zenkakuUnits.toFixed(1)),
    lines,
    paragraphs,
    manuscript400Pages,
  }
}

function emptyIssueCounts(): TextIssueCounts {
  return {
    total: 0,
    critical: 0,
    bidiControl: 0,
    promptTag: 0,
    zeroWidth: 0,
    controlChar: 0,
    exoticSpace: 0,
    kangxiRadical: 0,
    cjkRadical: 0,
    sjisUnencodable: 0,
    cp932Ext: 0,
    variantKanji: 0,
    hyphenVariant: 0,
    waveDashVariant: 0,
    nfdCombining: 0,
  }
}

function incrementCount(counts: TextIssueCounts, category: TextIssueCategory, severity: TextIssueSeverity) {
  counts.total += 1
  if (severity === 'critical') counts.critical += 1
  switch (category) {
    case 'bidi-control':
      counts.bidiControl += 1
      break
    case 'prompt-tag':
      counts.promptTag += 1
      break
    case 'zero-width':
      counts.zeroWidth += 1
      break
    case 'control-char':
      counts.controlChar += 1
      break
    case 'exotic-space':
      counts.exoticSpace += 1
      break
    case 'kangxi-radical':
      counts.kangxiRadical += 1
      break
    case 'cjk-radical':
      counts.cjkRadical += 1
      break
    case 'sjis-unencodable':
      counts.sjisUnencodable += 1
      break
    case 'cp932-ext':
      counts.cp932Ext += 1
      break
    case 'variant-kanji':
      counts.variantKanji += 1
      break
    case 'hyphen-variant':
      counts.hyphenVariant += 1
      break
    case 'wave-dash-variant':
      counts.waveDashVariant += 1
      break
    case 'nfd-combining':
      counts.nfdCombining += 1
      break
  }
}

export function inspectTextIssues(
  text: string,
  { buildSegments = true }: { buildSegments?: boolean } = {}
): {
  counts: TextIssueCounts
  segments: XraySegment[]
  truncated: boolean
} {
  const counts = emptyIssueCounts()
  const segments: XraySegment[] = []
  let plainBuffer = ''
  let truncated = false

  const cps = Array.from(text)
  const hasAnyHyphenVariant = cps.some((ch) => {
    const cp = ch.codePointAt(0) ?? 0
    return HYPHEN_VARIANT_NAMES[cp] !== undefined
  })
  const hasWaveU301c = text.includes('\u301C')
  const hasWaveUff5e = text.includes('\uFF5E')
  const hasWaveMix = hasWaveU301c && hasWaveUff5e

  let line = 1
  let column = 1

  const flushPlain = () => {
    if (plainBuffer.length > 0 && buildSegments) {
      segments.push({ kind: 'plain', text: plainBuffer })
      plainBuffer = ''
    } else {
      plainBuffer = ''
    }
  }

  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i]
    const cp = ch.codePointAt(0) ?? 0
    const cpHex = formatCodePointHex(cp)

    if (buildSegments && i === XRAY_MAX_CODEPOINTS) {
      flushPlain()
      truncated = true
    }

    const canPushSegment = buildSegments && i < XRAY_MAX_CODEPOINTS

    let issue: Omit<Extract<XraySegment, { kind: 'issue' }>, 'kind' | 'line' | 'column'> | null =
      null

    if (BIDI_CONTROL_NAMES[cp]) {
      issue = {
        category: 'bidi-control',
        severity: 'critical',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[${BIDI_CONTROL_NAMES[cp]} ${cpHex}]`,
        actionLabel: '双方向制御文字（表示順偽装・Trojan Source要因）',
      }
    } else if (cp >= 0xe0000 && cp <= 0xe007f) {
      issue = {
        category: 'prompt-tag',
        severity: 'critical',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[TAG ${cpHex}]`,
        actionLabel: 'Unicode不可視タグ（隠しプロンプト注入疑い）',
      }
    } else if (isVariationSelector(cp)) {
      if (isLegitimateEmojiVs16(cps, i)) {
        issue = null
      } else if (isLegitimateCjkIvs(cps, i)) {
        issue = {
          category: 'variant-kanji',
          severity: 'info',
          raw: ch,
          codePoint: cpHex,
          badgeLabel: `[IVS ${cpHex}]`,
          actionLabel: '漢字異体字セレクタ（標準では維持・一部システム不可）',
        }
      } else {
        issue = {
          category: 'prompt-tag',
          severity: 'critical',
          raw: ch,
          codePoint: cpHex,
          badgeLabel: `[VS ${cpHex}]`,
          actionLabel: '不正位置・連続異体字セレクタ（隠しデータ疑い）',
        }
      }
    } else if (ZERO_WIDTH_NAMES[cp]) {
      if (cp === 0x200d && isLegitimateEmojiZwj(cps, i)) {
        issue = null
      } else {
        issue = {
          category: 'zero-width',
          severity: 'high',
          raw: ch,
          codePoint: cpHex,
          badgeLabel: `[${ZERO_WIDTH_NAMES[cp]} ${cpHex}]`,
          actionLabel: 'ゼロ幅・不可視フォーマット文字',
        }
      }
    } else if (
      ((cp >= 0x0000 && cp <= 0x001f) || (cp >= 0x007f && cp <= 0x009f)) &&
      cp !== 0x09 &&
      cp !== 0x0a &&
      cp !== 0x0d
    ) {
      issue = {
        category: 'control-char',
        severity: 'medium',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[CTRL ${cpHex}]`,
        actionLabel: '制御文字',
      }
    } else if (cp === 0x2028 || cp === 0x2029) {
      issue = {
        category: 'control-char',
        severity: 'medium',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[${cp === 0x2028 ? 'LS' : 'PS'} ${cpHex}]`,
        actionLabel: 'Unicode行・段落区切り文字',
      }
    } else if (EXOTIC_SPACE_NAMES[cp]) {
      issue = {
        category: 'exotic-space',
        severity: 'medium',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[${EXOTIC_SPACE_NAMES[cp]} ${cpHex}]`,
        actionLabel: '特殊空白（通常空白へ正規化推奨）',
      }
    } else if (isKangxiRadical(cp)) {
      const target = resolveRadicalToKanji(ch)
      issue = {
        category: 'kangxi-radical',
        severity: 'high',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: target ? `[部首:${ch}->${target}]` : `[部首 ${cpHex}]`,
        actionLabel: '康煕部首（見た目と別コードポイント）',
      }
    } else if (isCjkRadicalSupplement(cp)) {
      const target = resolveRadicalToKanji(ch)
      issue = {
        category: 'cjk-radical',
        severity: 'high',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: target ? `[部首補助:${ch}->${target}]` : `[部首補助 ${cpHex}]`,
        actionLabel: 'CJK部首補助',
      }
    } else if (cp === 0x3099 || cp === 0x309a) {
      issue = {
        category: 'nfd-combining',
        severity: 'medium',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[結合濁点 ${cpHex}]`,
        actionLabel: 'Mac等NFD分離濁点・半濁点',
      }
    } else if (HYPHEN_VARIANT_NAMES[cp] && hasAnyHyphenVariant) {
      issue = {
        category: 'hyphen-variant',
        severity: 'info',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[${HYPHEN_VARIANT_NAMES[cp]} ${cpHex}]`,
        actionLabel: 'ハイフン・ダッシュ・負号揺れ',
      }
    } else if (hasWaveMix && (cp === 0x301c || cp === 0xff5e)) {
      issue = {
        category: 'wave-dash-variant',
        severity: 'info',
        raw: ch,
        codePoint: cpHex,
        badgeLabel: `[波ダッシュ ${cpHex}]`,
        actionLabel: 'U+301CとU+FF5Eの混在',
      }
    } else if (VARIANT_KANJI_MAP[ch]) {
      const sjisClass = classifyCp932Char(ch)
      issue = {
        category: 'variant-kanji',
        severity: 'info',
        raw: ch,
        codePoint: cpHex,
        badgeLabel:
          sjisClass === 'unencodable'
            ? `[異体字:${ch}/SJIS不可]`
            : `[異体字:${ch}(維持)]`,
        actionLabel: `人名・旧字異体字（新字体候補: ${VARIANT_KANJI_MAP[ch]}）`,
      }
    } else if (ch !== '\n' && ch !== '\r' && ch !== '\t') {
      const sjisClass = classifyCp932Char(ch)
      if (sjisClass === 'unencodable') {
        issue = {
          category: 'sjis-unencodable',
          severity: 'high',
          raw: ch,
          codePoint: cpHex,
          badgeLabel: `[SJIS不可 ${cpHex}]`,
          actionLabel: 'Shift_JIS(CP932)変換不能文字',
        }
      } else if (sjisClass === 'cp932-ext') {
        const replacement =
          getCircledNumberValue(cp) !== null
            ? formatCircledNumber(getCircledNumberValue(cp)!, 'paren')
            : PLATFORM_SYMBOL_MAP[ch] || null
        issue = {
          category: 'cp932-ext',
          severity: 'medium',
          raw: ch,
          codePoint: cpHex,
          badgeLabel: replacement
            ? `[機種依存:${ch}->${replacement}]`
            : `[機種依存 ${cpHex}]`,
          actionLabel: 'CP932拡張・機種依存文字（JIS X 0208外）',
        }
      }
    }

    if (issue) {
      incrementCount(counts, issue.category, issue.severity)
      if (canPushSegment) {
        flushPlain()
        segments.push({
          kind: 'issue',
          ...issue,
          line,
          column,
        })
      }
    } else if (canPushSegment) {
      plainBuffer += ch
    }

    if (ch === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
  }

  flushPlain()
  return { counts, segments, truncated }
}

function mergeMacNfdCombining(text: string): { text: string; mergedCount: number } {
  const cps = Array.from(text)
  const out: string[] = []
  let mergedCount = 0

  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i]
    const cp = ch.codePointAt(0) ?? 0
    const isTargetCombiner =
      cp === 0x3099 || cp === 0x309a || (cp >= 0x0300 && cp <= 0x036f)
    if (isTargetCombiner && out.length > 0) {
      const prev = out[out.length - 1]
      const combined = (prev + ch).normalize('NFC')
      if (Array.from(combined).length === 1 && combined !== prev) {
        out[out.length - 1] = combined
        mergedCount += 1
        continue
      }
    }
    out.push(ch)
  }

  return { text: out.join(''), mergedCount }
}

function toHalfwidthAlphanumericChar(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0
  if (
    (cp >= 0xff10 && cp <= 0xff19) ||
    (cp >= 0xff21 && cp <= 0xff3a) ||
    (cp >= 0xff41 && cp <= 0xff5a)
  ) {
    return String.fromCodePoint(cp - 0xfee0)
  }
  return ch
}

function toFullwidthAlphanumericChar(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0
  if (
    (cp >= 0x30 && cp <= 0x39) ||
    (cp >= 0x41 && cp <= 0x5a) ||
    (cp >= 0x61 && cp <= 0x7a)
  ) {
    return String.fromCodePoint(cp + 0xfee0)
  }
  return ch
}

function isDigitChar(ch: string | undefined): boolean {
  if (!ch) return false
  const cp = ch.codePointAt(0) ?? 0
  return (cp >= 0x30 && cp <= 0x39) || (cp >= 0xff10 && cp <= 0xff19)
}

export function cleanText(
  input: string,
  options: CleanerOptions
): TextCleanResult {
  const beforeMetrics = computeTextMetrics(input, options.newlineStyle)
  const beforeInspection = inspectTextIssues(input, { buildSegments: true })

  const summary: TextCleanSummary = {
    totalReplacements: 0,
    removedInvisibleCount: 0,
    repairedRadicalCount: 0,
    normalizedSpaceCount: 0,
    expandedSymbolCount: 0,
    convertedWidthCount: 0,
    unifiedHyphenCount: 0,
    unifiedWaveDashCount: 0,
    convertedVariantKanjiCount: 0,
    mergedNfdCount: 0,
  }

  if (options.preset === 'inspect-only') {
    return {
      cleanedText: input,
      beforeMetrics,
      afterMetrics: beforeMetrics,
      summary,
      beforeIssueCounts: beforeInspection.counts,
      afterIssueCounts: beforeInspection.counts,
      xraySegments: beforeInspection.segments,
      xrayTruncated: beforeInspection.truncated,
    }
  }

  let working = input
  const shouldStripCjkIvs = options.stripCjkIvs || options.convertVariantKanji

  // Pass 1: 不可視・制御文字の除去
  if (options.removeInvisibleControls || shouldStripCjkIvs) {
    const cps1 = Array.from(working)
    const out1: string[] = []
    for (let i = 0; i < cps1.length; i++) {
      const ch = cps1[i]
      const cp = ch.codePointAt(0) ?? 0
      if (options.removeInvisibleControls) {
        if (BIDI_CONTROL_NAMES[cp] || (cp >= 0xe0000 && cp <= 0xe007f)) {
          summary.removedInvisibleCount += 1
          continue
        }
        if (isVariationSelector(cp)) {
          if (isLegitimateEmojiVs16(cps1, i)) {
            out1.push(ch)
            continue
          }
          if (isLegitimateCjkIvs(cps1, i)) {
            if (shouldStripCjkIvs) {
              summary.removedInvisibleCount += 1
              continue
            }
            out1.push(ch)
            continue
          }
          summary.removedInvisibleCount += 1
          continue
        }
        if (ZERO_WIDTH_NAMES[cp]) {
          if (!(cp === 0x200d && isLegitimateEmojiZwj(cps1, i))) {
            summary.removedInvisibleCount += 1
            continue
          }
        }
        if (
          ((cp >= 0x0000 && cp <= 0x001f) || (cp >= 0x007f && cp <= 0x009f)) &&
          cp !== 0x09 &&
          cp !== 0x0a &&
          cp !== 0x0d
        ) {
          summary.removedInvisibleCount += 1
          continue
        }
        if (cp === 0x2028 || cp === 0x2029) {
          out1.push('\n')
          summary.removedInvisibleCount += 1
          continue
        }
      } else if (shouldStripCjkIvs && isLegitimateCjkIvs(cps1, i)) {
        summary.removedInvisibleCount += 1
        continue
      }
      out1.push(ch)
    }
    working = out1.join('')
  }

  // Pass 2: 特殊空白・全角空白の正規化
  if (options.normalizeExoticSpaces || options.fullwidthSpaceToHalfwidth) {
    const cps2 = Array.from(working)
    const out2: string[] = []
    for (const ch of cps2) {
      const cp = ch.codePointAt(0) ?? 0
      if (options.normalizeExoticSpaces && EXOTIC_SPACE_NAMES[cp]) {
        out2.push(' ')
        summary.normalizedSpaceCount += 1
        continue
      }
      if (options.fullwidthSpaceToHalfwidth && cp === 0x3000) {
        out2.push(' ')
        summary.normalizedSpaceCount += 1
        continue
      }
      out2.push(ch)
    }
    working = out2.join('')
  }

  // Pass 3: 康煕部首・CJK部首補助の修復
  if (options.repairKangxiRadicals) {
    const cps3 = Array.from(working)
    const out3: string[] = []
    for (const ch of cps3) {
      const resolvedRadical = resolveRadicalToKanji(ch)
      if (resolvedRadical && resolvedRadical !== ch) {
        out3.push(resolvedRadical)
        summary.repairedRadicalCount += 1
        continue
      }
      out3.push(ch)
    }
    working = out3.join('')
  }

  // Pass 4: 人名・旧字異体字の変換（Pass 3の後段で適用し2段階衝突を防止）
  if (options.convertVariantKanji) {
    const cps4 = Array.from(working)
    const out4: string[] = []
    for (const ch of cps4) {
      if (VARIANT_KANJI_MAP[ch]) {
        out4.push(VARIANT_KANJI_MAP[ch])
        summary.convertedVariantKanjiCount += 1
        continue
      }
      out4.push(ch)
    }
    working = out4.join('')
  }

  // Pass 5: 丸数字・組文字・単位・ローマ数字・分数の安全展開
  if (options.circledNumberStyle !== 'keep' || options.expandPlatformSymbols) {
    const cps5 = Array.from(working)
    const out5: string[] = []
    for (const ch of cps5) {
      const cp = ch.codePointAt(0) ?? 0
      if (options.circledNumberStyle !== 'keep') {
        const circledVal = getCircledNumberValue(cp)
        if (circledVal !== null) {
          out5.push(formatCircledNumber(circledVal, options.circledNumberStyle))
          summary.expandedSymbolCount += 1
          continue
        }
      }
      if (options.expandPlatformSymbols && PLATFORM_SYMBOL_MAP[ch]) {
        out5.push(PLATFORM_SYMBOL_MAP[ch])
        summary.expandedSymbolCount += 1
        continue
      }
      out5.push(ch)
    }
    working = out5.join('')
  }

  // Pass 6: 半角カナ ⇔ 全角カナ変換（結合濁点合成の前に実施）
  if (options.katakanaWidth !== 'keep') {
    const cps6 = Array.from(working)
    const out6: string[] = []
    for (let i = 0; i < cps6.length; i++) {
      const ch = cps6[i]
      if (options.katakanaWidth === 'fullwidth') {
        const next = cps6[i + 1]
        if (next && HALFWIDTH_KANA_PAIR_MAP[ch + next]) {
          out6.push(HALFWIDTH_KANA_PAIR_MAP[ch + next])
          summary.convertedWidthCount += 1
          i += 1
          continue
        }
        if (HALFWIDTH_KANA_SINGLE_MAP[ch]) {
          out6.push(HALFWIDTH_KANA_SINGLE_MAP[ch])
          summary.convertedWidthCount += 1
          continue
        }
      } else if (
        options.katakanaWidth === 'halfwidth' &&
        FULLWIDTH_TO_HALFWIDTH_KANA_MAP[ch]
      ) {
        out6.push(FULLWIDTH_TO_HALFWIDTH_KANA_MAP[ch])
        summary.convertedWidthCount += 1
        continue
      }
      out6.push(ch)
    }
    working = out6.join('')
  }

  // Pass 7: Mac NFD 結合濁点・半濁点合成（半角カナ変換後に適用し冪等性を保証）
  if (options.normalizeMacNfd) {
    const nfdRes = mergeMacNfdCombining(working)
    working = nfdRes.text
    summary.mergedNfdCount = nfdRes.mergedCount
  }

  // Pass 8: 波ダッシュ・ハイフン（数字間長音符含む）・スマートクォート・英数字幅統一
  if (
    options.waveDashTarget !== 'keep' ||
    options.hyphenTarget !== 'keep' ||
    options.normalizeSmartQuotes ||
    options.alphanumericWidth !== 'keep'
  ) {
    const cps8 = Array.from(working)
    const out8: string[] = []
    for (let i = 0; i < cps8.length; i++) {
      const ch = cps8[i]
      const cp = ch.codePointAt(0) ?? 0

      if (options.waveDashTarget === 'u301c' && cp === 0xff5e) {
        out8.push('\u301C')
        summary.unifiedWaveDashCount += 1
        continue
      }
      if (options.waveDashTarget === 'uff5e' && cp === 0x301c) {
        out8.push('\uFF5E')
        summary.unifiedWaveDashCount += 1
        continue
      }

      if (options.hyphenTarget === 'ascii-hyphen') {
        if (HYPHEN_VARIANT_NAMES[cp]) {
          out8.push('-')
          summary.unifiedHyphenCount += 1
          continue
        }
        if (
          cp === 0x30fc &&
          isDigitChar(cps8[i - 1]) &&
          isDigitChar(cps8[i + 1])
        ) {
          out8.push('-')
          summary.unifiedHyphenCount += 1
          continue
        }
      }

      if (options.normalizeSmartQuotes) {
        if (cp === 0x201c || cp === 0x201d) {
          out8.push('"')
          summary.convertedWidthCount += 1
          continue
        }
        if (cp === 0x2018 || cp === 0x2019) {
          out8.push("'")
          summary.convertedWidthCount += 1
          continue
        }
      }

      if (options.alphanumericWidth === 'halfwidth') {
        const converted = toHalfwidthAlphanumericChar(ch)
        if (converted !== ch) {
          out8.push(converted)
          summary.convertedWidthCount += 1
          continue
        }
      } else if (options.alphanumericWidth === 'fullwidth') {
        const converted = toFullwidthAlphanumericChar(ch)
        if (converted !== ch) {
          out8.push(converted)
          summary.convertedWidthCount += 1
          continue
        }
      }

      out8.push(ch)
    }
    working = out8.join('')
  }

  let cleanedText = working

  if (options.trimLineEndSpaces) {
    cleanedText = cleanedText
      .split('\n')
      .map((line) => line.replace(/[ \t]+(\r?)$/, '$1'))
      .join('\n')
  }

  if (options.collapseBlankLines) {
    cleanedText = cleanedText.replace(/(?:\r?\n){3,}/g, '\n\n')
  }

  if (options.newlineStyle === 'lf') {
    cleanedText = cleanedText.replace(/\r\n?/g, '\n')
  } else if (options.newlineStyle === 'crlf') {
    cleanedText = cleanedText.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')
  }

  summary.totalReplacements =
    summary.removedInvisibleCount +
    summary.repairedRadicalCount +
    summary.normalizedSpaceCount +
    summary.expandedSymbolCount +
    summary.convertedWidthCount +
    summary.unifiedHyphenCount +
    summary.unifiedWaveDashCount +
    summary.convertedVariantKanjiCount +
    summary.mergedNfdCount

  const afterMetrics = computeTextMetrics(cleanedText, options.newlineStyle)
  const afterInspection = inspectTextIssues(cleanedText, { buildSegments: false })

  return {
    cleanedText,
    beforeMetrics,
    afterMetrics,
    summary,
    beforeIssueCounts: beforeInspection.counts,
    afterIssueCounts: afterInspection.counts,
    xraySegments: beforeInspection.segments,
    xrayTruncated: beforeInspection.truncated,
  }
}
