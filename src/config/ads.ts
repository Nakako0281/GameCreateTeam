/**
 * 広告（AdSense）とアクセス解析（GA4）のスクリプトを読み込むページの判定（#94 Phase 2・2026-12-08 決定）。
 *
 * これらのスクリプトは同じページの入力欄を技術的には読める立場にあり、CSP では防げない。
 * そのため、機密性の高い5ツールには、環境変数を設定してもどちらも読み込まない。法務ページは広告だけ読み込まない。
 * 広告を載せるページの CSP は scripts/ads-csp.mjs がビルド結果から自動で決める。
 */
export const CONFIDENTIAL_TOOL_SLUGS: readonly string[] = [
  'ai-pii-masker',
  'pdf-redactor',
  'config-sanitizer',
  'offline-qr-password',
  'regex-tester-jp',
]

const toolSlug = (pathname: string) => /^\/tools\/([^/]+)\/?$/.exec(pathname)?.[1]

/** 機密性の高いツール以外の全ページを許可する */
export function isAnalyticsEligiblePath(pathname: string): boolean {
  return !CONFIDENTIAL_TOOL_SLUGS.includes(toolSlug(pathname) ?? '')
}

/** トップページと、機密性の高いツールを除くツールページだけを許可する（未知のページは広告なし） */
export function isAdEligiblePath(pathname: string): boolean {
  if (pathname === '/') return true
  return toolSlug(pathname) !== undefined && isAnalyticsEligiblePath(pathname)
}
