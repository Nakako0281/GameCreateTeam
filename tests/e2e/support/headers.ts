const escapeRegExp = (s: string) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')

/**
 * Cloudflare Workers 静的アセットの `_headers` を、指定したページへ適用した結果として解決する。
 * ルールは記載順ではなく「パス文字列のバイト順」で適用される（wrangler 4.171.1 の実装と実測で確認・2026-12-08）。
 * 各ルールは `! 名前` の削除 ➔ 設定の順で働き、別ルールの同名ヘッダーは結合される。
 */
export function resolveHeaders(
  content: string,
  pathname: string,
  host = 'temotobox.com'
): Record<string, string> {
  const rules = new Map<string, { unset: string[]; set: [string, string][] }>()
  let current: { unset: string[]; set: [string, string][] } | undefined
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    if (!/^\s/.test(raw)) {
      current = rules.get(line) ?? { unset: [], set: [] }
      rules.set(line, current)
    } else if (line.startsWith('!')) {
      current?.unset.push(line.slice(1).trim().toLowerCase())
    } else {
      const idx = line.indexOf(':')
      current?.set.push([line.slice(0, idx).trim().toLowerCase(), line.slice(idx + 1).trim()])
    }
  }

  const headers: Record<string, string> = {}
  const sorted = [...rules].sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
  for (const [pattern, { unset, set }] of sorted) {
    const source = pattern
      .split('*')
      .map(escapeRegExp)
      .join('.*')
      .replace(/:[A-Za-z]\w*/g, '[^/.]+')
    const target = pattern.startsWith('https://') ? `https://${host}${pathname}` : pathname
    if (!new RegExp(`^${source}$`).test(target)) continue
    for (const name of unset) delete headers[name]
    for (const [name, value] of set) {
      headers[name] = name in headers ? `${headers[name]}, ${value}` : value
    }
  }
  return headers
}
