import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  JS_BUNDLE_BUDGETS,
  findCorruptedCharacters,
  findUnqualifiedZeroSendClaims,
  validateJsBundleBudget,
  validateRobotsAndCanonical,
} from '../../scripts/audit-seo-adsense.mjs'
import { stripHtmlNul } from '../../scripts/strip-html-nul.mjs'

describe('corrupted characters in built HTML (L-28)', () => {
  it('flags NUL and U+FFFD with surrounding context, and passes clean Japanese', () => {
    expect(findCorruptedCharacters('ここにリ\0アルタイム出力')).toEqual(['ここにリ<?>アルタイム出力'])
    expect(findCorruptedCharacters('診\0\0断データ')).toHaveLength(1)
    expect(findCorruptedCharacters('リ\uFFFDアル')).toHaveLength(1)
    expect(findCorruptedCharacters('ここにリアルタイム出力されます')).toEqual([])
  })

  it('restores the original text by stripping NUL from nested HTML files only', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'strip-nul-'))
    try {
      fs.mkdirSync(path.join(dir, 'tools', 'x'), { recursive: true })
      const html = path.join(dir, 'tools', 'x', 'index.html')
      const bin = path.join(dir, 'asset.bin')
      fs.writeFileSync(html, '生成・診\0\0断データ')
      fs.writeFileSync(bin, 'a\0b')
      expect(stripHtmlNul(dir)).toBe(1)
      expect(fs.readFileSync(html, 'utf-8')).toBe('生成・診断データ')
      expect(fs.readFileSync(bin, 'utf-8')).toBe('a\0b')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('audit-seo-adsense zero-send claim accuracy (Issue #53 / L-14)', () => {
  it('flags unconditional one-byte or unqualified zero-transmission claims', () => {
    const badSamples = [
      '入力テキストやファイルを 1 バイトもサーバーへ送信せず処理します。',
      'TemotoBox | ブラウザ完結・ゼロ送信 実務Webツール集',
      '2. ご自身の目で「外部通信ゼロ」を検証する3ステップ',
      'ブラウザ完結・外部送信なし',
      'サーバー送信ゼロで動作します。',
      '通信が発生しないため、社内ネットワークでも利用できます。',
      '外部通信が0件であることを確認できます。',
      '外部通信を行わないサイト設計です。',
    ]

    for (const sample of badSamples) {
      const hits = findUnqualifiedZeroSendClaims(sample)
      expect(hits.length, `Expected violation for: ${sample}`).toBeGreaterThan(0)
    }
  })

  it('allows input-scoped zero-send wording and legal/telecommunications terms', () => {
    const goodSamples = [
      'TemotoBox | 入力データ送信ゼロのブラウザ完結・実務ワークベンチ',
      'ブラウザ完結・入力データ送信なし',
      '入力データの外部送信は一切発生せず、そのまま持ち帰れます。',
      '処理を実行してもツール由来のAPI通信（POST送信等）が一切発生しないことを確認できます。',
      '電気通信事業法「外部送信規律」に基づく公表事項（Google Analytics 4 / Google AdSense）',
      '入力内容を含む外部送信は発生しません。',
      '入力ファイルの内容が外部へ送信されることなく変換できます。',
    ]

    for (const sample of goodSamples) {
      const hits = findUnqualifiedZeroSendClaims(sample)
      expect(hits, `Unexpected violation for: ${sample}`).toEqual([])
    }
  })

  it('rejects relative Sitemap URLs and preview/placeholder canonical or sitemap hosts (L-17)', () => {
    expect(
      validateRobotsAndCanonical({
        robotsTxt:
          'User-agent: *\nAllow: /\n\nSitemap: https://temotobox.com/sitemap-index.xml\n',
        canonicalEntries: [
          { route: '/', href: 'https://temotobox.com/' },
          {
            route: '/tools/pdf-redactor/',
            href: 'https://temotobox.com/tools/pdf-redactor/',
          },
        ],
        sitemapXmls: [
          {
            name: 'sitemap-0.xml',
            content:
              '<urlset><url><loc>https://temotobox.com/</loc></url></urlset>',
          },
        ],
      })
    ).toEqual([])

    const bad = validateRobotsAndCanonical({
      robotsTxt: 'User-agent: *\nSitemap: /sitemap-index.xml\n',
      canonicalEntries: [
        { route: '/', href: 'https://abc123.gamecreateteam.pages.dev/' },
        { route: '/about/', href: 'https://example.com/about/' },
      ],
      sitemapXmls: [
        {
          name: 'sitemap-0.xml',
          content:
            '<urlset><url><loc>https://preview.workers.dev/</loc></url></urlset>',
        },
      ],
    })
    expect(bad.some((e) => e.includes('robots.txt Sitemap directive'))).toBe(true)
    expect(bad.some((e) => e.includes('gamecreateteam.pages.dev'))).toBe(true)
    expect(bad.some((e) => e.includes('example.com'))).toBe(true)
    expect(bad.some((e) => e.includes('preview.workers.dev'))).toBe(true)
  })

  it('enforces JS bundle size budgets for standard chunks, PDF chunks, and total standard JS (Issue #59)', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'temotobox-budget-'))
    try {
      const astroDir = path.join(tmpRoot, '_astro')
      fs.mkdirSync(astroDir, { recursive: true })

      fs.writeFileSync(path.join(astroDir, 'app.abc.js'), Buffer.alloc(100 * 1024))
      fs.writeFileSync(path.join(astroDir, 'pdf.xyz.js'), Buffer.alloc(450 * 1024))
      fs.writeFileSync(
        path.join(astroDir, 'pdf-rasterizer.client.123.js'),
        Buffer.alloc(450 * 1024)
      )

      const ok = validateJsBundleBudget(tmpRoot, JS_BUNDLE_BUDGETS)
      expect(ok.errors).toEqual([])
      expect(ok.stats.chunkCount).toBe(3)
      expect(ok.stats.totalStandardJsKb).toBe(100)

      // 通常チャンク上限超過
      fs.writeFileSync(path.join(astroDir, 'huge.abc.js'), Buffer.alloc(230 * 1024))
      const overChunk = validateJsBundleBudget(tmpRoot, JS_BUNDLE_BUDGETS)
      expect(
        overChunk.errors.some(
          (e) => e.includes('[BundleBudget]') && e.includes('huge.abc.js')
        )
      ).toBe(true)
      fs.rmSync(path.join(astroDir, 'huge.abc.js'))

      // PDFチャンク上限超過
      fs.writeFileSync(path.join(astroDir, 'pdf.xyz.js'), Buffer.alloc(610 * 1024))
      const overPdf = validateJsBundleBudget(tmpRoot, JS_BUNDLE_BUDGETS)
      expect(
        overPdf.errors.some(
          (e) => e.includes('[BundleBudget]') && e.includes('pdf.xyz.js')
        )
      ).toBe(true)
      fs.writeFileSync(path.join(astroDir, 'pdf.xyz.js'), Buffer.alloc(450 * 1024))

      // 通常チャンク合計上限超過
      for (let i = 0; i < 5; i++) {
        fs.writeFileSync(
          path.join(astroDir, `mod${i}.js`),
          Buffer.alloc(180 * 1024)
        )
      }
      const overTotal = validateJsBundleBudget(tmpRoot, JS_BUNDLE_BUDGETS)
      expect(
        overTotal.errors.some(
          (e) =>
            e.includes('[BundleBudget]') && e.includes('Total standard JS')
        )
      ).toBe(true)
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })
})
