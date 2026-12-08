/**
 * 広告スクリプトを読み込むページの判定（#94 Phase 2・2026-12-08 決定）。
 *
 * 広告スクリプトは同じページの入力欄を技術的には読める立場にあり、CSP では防げない。
 * そのため、機密性の高い5ツールと法務ページには PUBLIC_ADSENSE_CLIENT 設定時も読み込まない。
 * 広告を載せるページの CSP は scripts/ads-csp.mjs がビルド結果から自動で決める。
 */
export const AD_FREE_TOOL_SLUGS: readonly string[] = [
  'ai-pii-masker',
  'pdf-redactor',
  'config-sanitizer',
  'offline-qr-password',
  'regex-tester-jp',
]

/** トップページと、広告なし指定のないツールページだけを許可する（未知のページは広告なし） */
export function isAdEligiblePath(pathname: string): boolean {
  if (pathname === '/') return true
  const slug = /^\/tools\/([^/]+)\/?$/.exec(pathname)?.[1]
  return slug !== undefined && !AD_FREE_TOOL_SLUGS.includes(slug)
}
