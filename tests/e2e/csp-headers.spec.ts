import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

/**
 * #94 Phase 1: public/_headers の本番 CSP を astro preview 上で実際に適用して検証する。
 *
 * astro preview は Cloudflare Pages の `_headers` を解釈しないため、従来の E2E は
 * CSP 未適用の状態でしか走っていなかった。本 spec ではドキュメント応答に `_headers`
 * の `/*` ブロックのヘッダーを付与し、全公開ルートと Worker/Blob を使う代表フローで
 * CSP 違反（securitypolicyviolation）が 0 件であることを物理的に証明する。
 */

const HEADERS_FILE = path.join(process.cwd(), 'public', '_headers')

const ALL_ROUTES = [
  '/',
  '/about/',
  '/privacy/',
  '/terms/',
  '/contact/',
  '/tools/ai-pii-masker/',
  '/tools/csv-encoding-fixer/',
  '/tools/image-exif-cleaner/',
  '/tools/pdf-redactor/',
  '/tools/pdf-organizer/',
  '/tools/ai-markdown-formatter/',
  '/tools/config-sanitizer/',
  '/tools/text-cleaner/',
  '/tools/offline-qr-password/',
  '/tools/jp-business-days/',
  '/tools/regex-tester-jp/',
]

/** `_headers` の最初の `/*` ブロックを { name: value } として取り出す */
function parseGlobalHeaders(content: string): Record<string, string> {
  const headers: Record<string, string> = {}
  let inGlobal = false
  for (const raw of content.split(/\r?\n/)) {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) {
      if (inGlobal && raw.trim() === '') inGlobal = false
      continue
    }
    if (!raw.startsWith(' ')) {
      inGlobal = raw.trim() === '/*'
      continue
    }
    if (!inGlobal) continue
    const idx = raw.indexOf(':')
    if (idx === -1) continue
    headers[raw.slice(0, idx).trim()] = raw.slice(idx + 1).trim()
  }
  return headers
}

const GLOBAL_HEADERS = parseGlobalHeaders(fs.readFileSync(HEADERS_FILE, 'utf-8'))
const CSP = GLOBAL_HEADERS['Content-Security-Policy']

function cspDirective(name: string): string[] {
  const d = CSP.split(';')
    .map((s) => s.trim())
    .find((s) => s.split(/\s+/)[0] === name)
  return d ? d.split(/\s+/).slice(1) : []
}

async function applyProductionHeaders(page: Page) {
  await page.route('**/*', async (route) => {
    const req = route.request()
    if (req.resourceType() !== 'document') {
      await route.continue()
      return
    }
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), ...GLOBAL_HEADERS },
    })
  })
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations: string[] }
    w.__cspViolations = []
    document.addEventListener('securitypolicyviolation', (e) => {
      w.__cspViolations.push(`${e.effectiveDirective} blocked ${e.blockedURI || '(inline)'} @ ${e.sourceFile}:${e.lineNumber}`)
    })
  })
}

async function collectViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations ?? [])
}

test.describe('production CSP from public/_headers (#94 Phase 1)', () => {
  test('declares the zero-send hardening and GA4 official directives', () => {
    expect(CSP, 'Content-Security-Policy must exist in the /* block').toBeTruthy()
    expect(cspDirective('form-action')).toEqual(["'none'"])
    expect(cspDirective('frame-ancestors')).toEqual(["'none'"])
    expect(cspDirective('object-src')).toEqual(["'none'"])
    expect(cspDirective('worker-src')).toEqual(["'self'", 'blob:'])
    expect(cspDirective('script-src')).not.toContain("'unsafe-eval'")
    // GA4 (Analytics without Ads features) — developers.google.com/tag-platform/security/guides/csp
    const connect = cspDirective('connect-src')
    for (const host of ['https://www.googletagmanager.com', 'https://*.google-analytics.com', 'https://*.google.com']) {
      expect(connect).toContain(host)
    }
    const img = cspDirective('img-src')
    for (const host of ['https://www.googletagmanager.com', 'https://*.google-analytics.com']) {
      expect(img).toContain(host)
    }
  })

  test('positive control: the violation detector catches a blocked external image', async ({ page }) => {
    await applyProductionHeaders(page)
    await page.route('https://csp-probe.invalid/**', (r) => r.abort())
    await page.goto('/about/', { waitUntil: 'networkidle' })
    await page.evaluate(() => {
      const img = document.createElement('img')
      img.src = 'https://csp-probe.invalid/pixel.png'
      document.body.appendChild(img)
    })
    await expect.poll(() => collectViolations(page)).toEqual([expect.stringContaining('img-src blocked https://csp-probe.invalid')])
  })

  test('renders every published route with zero CSP violations under the real headers', async ({ page }) => {
    await applyProductionHeaders(page)
    const failures: string[] = []
    for (const route of ALL_ROUTES) {
      const res = await page.goto(route, { waitUntil: 'networkidle' })
      expect(res?.headers()['content-security-policy']).toBe(CSP)
      const v = await collectViolations(page)
      if (v.length) failures.push(`${route}: ${v.join(' | ')}`)
    }
    expect(failures).toEqual([])
  })

  test('runs PDF.js worker and blob downloads with zero CSP violations', async ({ page }) => {
    await applyProductionHeaders(page)

    await page.goto('/tools/pdf-redactor/', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'サンプル機密PDFを試す' }).click()
    await expect(page.getByTestId('pdf-before-summary')).toBeVisible({ timeout: 20000 })
    await page.getByRole('button', { name: /PII候補を一括黒塗り/ }).click()
    await page.getByTestId('generate-redacted-pdf-btn').click()
    await expect(page.getByTestId('pdf-redacted-result')).toBeVisible({ timeout: 20000 })
    expect(await collectViolations(page)).toEqual([])

    await page.goto('/tools/pdf-organizer/', { waitUntil: 'networkidle' })
    await page.getByTestId('load-sample-pdfs-btn').click()
    await page.getByTestId('generate-organized-pdf-btn').click()
    await expect(page.getByTestId('download-organized-pdf').first()).toBeVisible({ timeout: 20000 })
    expect(await collectViolations(page)).toEqual([])
  })
})
