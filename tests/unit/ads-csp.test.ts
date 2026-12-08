import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AD_PAGE_CSP,
  BASELINE_CSP,
  applyAdsCsp,
  resolveAdsCspMode,
} from '../../scripts/ads-csp.mjs'
import { CONFIDENTIAL_TOOL_SLUGS, isAdEligiblePath, isAnalyticsEligiblePath } from '../../src/config/ads'
import { PUBLISHED_TOOLS } from '../../src/data/tools'
import { resolveHeaders } from '../e2e/support/headers'

const PUBLIC_HEADERS = fs.readFileSync(path.join(process.cwd(), 'public', '_headers'), 'utf-8')
const STRICT_CSP = resolveHeaders(PUBLIC_HEADERS, '/about/')['content-security-policy']
const SITE = 'https://temotobox.com'
const AD_HTML =
  '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-0"></script>'

describe('ad page eligibility (#94 Phase 2)', () => {
  it('never loads ads or analytics on the five confidential tools, nor ads on legal or unknown pages', () => {
    expect([...CONFIDENTIAL_TOOL_SLUGS].sort()).toEqual([
      'ai-pii-masker',
      'config-sanitizer',
      'offline-qr-password',
      'pdf-redactor',
      'regex-tester-jp',
    ])
    for (const slug of CONFIDENTIAL_TOOL_SLUGS) {
      expect(PUBLISHED_TOOLS.some((t) => t.slug === slug), `${slug} must be a real tool`).toBe(true)
      expect(isAdEligiblePath(`/tools/${slug}/`)).toBe(false)
      expect(isAdEligiblePath(`/tools/${slug}`)).toBe(false)
      expect(isAnalyticsEligiblePath(`/tools/${slug}/`)).toBe(false)
      expect(isAnalyticsEligiblePath(`/tools/${slug}`)).toBe(false)
    }
    for (const p of ['/about/', '/privacy/', '/terms/', '/contact/', '/404', '/tools/', '/tools/a/b/']) {
      expect(isAdEligiblePath(p), p).toBe(false)
    }
    for (const p of ['/', '/about/', '/tools/text-cleaner/']) {
      expect(isAnalyticsEligiblePath(p), p).toBe(true)
    }
    expect(isAdEligiblePath('/')).toBe(true)
    expect(isAdEligiblePath('/tools/text-cleaner/')).toBe(true)
  })
})

describe('ad page CSP generation (#94 Phase 2)', () => {
  let dist: string
  const write = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(dist, rel)), { recursive: true })
    fs.writeFileSync(path.join(dist, rel), body)
  }
  const read = () => fs.readFileSync(path.join(dist, '_headers'), 'utf-8')

  beforeEach(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-csp-'))
    write('_headers', PUBLIC_HEADERS)
    write('about/index.html', '<p>no ads</p>')
  })
  afterEach(() => fs.rmSync(dist, { recursive: true, force: true }))

  it('leaves _headers byte-identical when no page loads the ad script', () => {
    expect(applyAdsCsp(dist, 'enforce', SITE)).toEqual([])
    expect(read()).toBe(PUBLIC_HEADERS)
  })

  it('replaces (not merges) the CSP on ad pages only, and keeps the other security headers', () => {
    write('index.html', AD_HTML)
    write('tools/text-cleaner/index.html', AD_HTML)
    expect(applyAdsCsp(dist, 'enforce', SITE)).toEqual(['/', '/tools/text-cleaner/'])

    for (const route of ['/', '/tools/text-cleaner/']) {
      const h = resolveHeaders(read(), route)
      expect(h['content-security-policy']).toBe(AD_PAGE_CSP)
      expect(h['content-security-policy-report-only']).toBeUndefined()
      expect(h['x-frame-options']).toBe('DENY')
      expect(h['strict-transport-security']).toBeTruthy()
    }
    for (const route of ['/about/', '/tools/ai-pii-masker/', '/index.html']) {
      expect(resolveHeaders(read(), route)['content-security-policy']).toBe(STRICT_CSP)
    }
  })

  it('keeps the strict CSP on preview hosts', () => {
    write('index.html', AD_HTML)
    applyAdsCsp(dist, 'enforce', SITE)
    const h = resolveHeaders(read(), '/', 'preview.example.workers.dev')
    expect(h['content-security-policy']).toBe(STRICT_CSP)
    expect(h['x-robots-tag']).toBe('noindex, nofollow')
    // ホスト名の「.」は任意の1文字として扱わない
    expect(resolveHeaders(read(), '/', 'temotoboxxcom')['content-security-policy']).toBe(STRICT_CSP)
  })

  it('models the Workers byte-order rule: a bare "/" override would be merged with "/*"', () => {
    const naive = `/*
  X-Test: strict
/
  ! X-Test
  X-Test: relaxed
`
    expect(resolveHeaders(naive, '/')['x-test']).toBe('relaxed, strict')
  })

  it('observes with Report-Only by default while still enforcing the baseline', () => {
    write('index.html', AD_HTML)
    applyAdsCsp(dist, resolveAdsCspMode(undefined), SITE)
    const h = resolveHeaders(read(), '/')
    expect(h['content-security-policy']).toBe(BASELINE_CSP)
    expect(h['content-security-policy-report-only']).toBe(AD_PAGE_CSP)
  })

  it('keeps the hardening directives in every ad policy and rejects unknown modes', () => {
    for (const csp of [AD_PAGE_CSP, BASELINE_CSP]) {
      for (const d of ["object-src 'none'", "form-action 'none'", "frame-ancestors 'none'", "base-uri 'self'"]) {
        expect(csp).toContain(d)
      }
    }
    expect(() => resolveAdsCspMode('off')).toThrow(/ADS_CSP_MODE/)
  })
})
