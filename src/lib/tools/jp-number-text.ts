/**
 * 日本語の書類によくある番号の書き方（全角・括弧・空白区切り）をそろえて探すための共通処理。
 * PIIマスカーとPDF墨消しで同じ判定を使い、片方だけ見落とす状態を防ぐ。
 */

export const PHONE_PATTERN_RE =
  /(?<![0-9A-Za-z-])(?:\+81[-‐‑–—−－ \t]?\d{1,4}[-‐‑–—−－ \t]\d{1,4}[-‐‑–—−－ \t]\d{3,4}|0\d{1,4}[ \t]?\(\d{1,4}\)[ \t‐‑–—−－-]?\d{3,4}|\(0\d{1,4}\)[ \t‐‑–—−－-]?\d{1,4}[-‐‑–—−－ \t]\d{3,4}|0\d{1,4}[-‐‑–—−－]\d{1,4}[-‐‑–—−－]\d{3,4}|0\d{1,4}[ \t\u3000]\d{1,4}[ \t\u3000]\d{3,4}|0[5789]0\d{8}|0120\d{6}|0800\d{7})(?![0-9A-Za-z-])/g

/**
 * 全角の英数字・ハイフン・括弧・プラスを半角へ置き換えた「検出用の写し」を作る。
 * どれも1文字→1文字なので位置はずれず、見つけた範囲は元の文字列から切り出せる。
 * 日本語の文書では「０３－１２３４－５６７８」「〒１００－０００１」のような全角表記が多く、
 * 半角だけを前提にした検出では素通りしていた（2026-12-18 の実測で判明）。
 */
export function toHalfWidthDigitText(text: string): string {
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

export function isValidJapanesePhone(matched: string): boolean {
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
