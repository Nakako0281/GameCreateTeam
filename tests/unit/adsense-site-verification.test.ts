import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '../..')
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf-8')

// サイト設定の adsenseAccountId を抽出（Vite の import.meta.env に依存しないよう静的に読む）
const accountId = read('src/config/site.ts').match(
  /adsenseAccountId:\s*'(ca-pub-\d{16})'/
)?.[1]

describe('AdSense site verification without loading ad scripts (#94 / #102)', () => {
  it('defines a well-formed publisher account id', () => {
    expect(accountId).toMatch(/^ca-pub-\d{16}$/)
  })

  it('serves an ads.txt line for the same publisher id', () => {
    const lines = read('public/ads.txt')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
    const pubId = accountId!.replace(/^ca-/, '')
    expect(lines).toContain(`google.com, ${pubId}, DIRECT, f08c47fec0942fa0`)
  })

  it('renders the verification meta tag unconditionally and keeps the ad script behind PUBLIC_ADSENSE_CLIENT', () => {
    const layout = read('src/layouts/BaseLayout.astro')
    expect(layout).toContain(
      '<meta name="google-adsense-account" content={SITE_CONFIG.adsenseAccountId} />'
    )
    // 広告スクリプト本体は環境変数設定時のみ（Strict CSP 導入前に読み込まない）
    expect(layout).toMatch(/adsenseClient && \(\s*<script/)
    expect(layout).not.toContain('ca-pub-')
  })
})
