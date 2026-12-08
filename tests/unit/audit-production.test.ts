import { describe, expect, it } from 'vitest'
import { auditProduction, blocksAllCrawlers } from '../../scripts/audit-production.mjs'
import { evaluateLocalWorkspace } from '../../scripts/ops_github.mjs'

const O = 'https://temotobox.com'
const page = (url: string, extra = '') =>
  `<html><head><link rel="canonical" href="${url}">${extra}</head></html>`

type Route = { status?: number; body?: string; headers?: Record<string, string> }

function healthySite(): Record<string, Route> {
  return {
    [`${O}/robots.txt`]: {
      body: `User-agent: *\nAllow: /\n\nSitemap: ${O}/sitemap-index.xml`,
    },
    [`${O}/ads.txt`]: {
      body: 'google.com, pub-4827778511264098, DIRECT, f08c47fec0942fa0',
    },
    [`${O}/sitemap-index.xml`]: { body: `<loc>${O}/sitemap-0.xml</loc>` },
    [`${O}/sitemap-0.xml`]: { body: `<loc>${O}/</loc><loc>${O}/about/</loc>` },
    [`${O}/`]: { body: page(`${O}/`) },
    [`${O}/about/`]: { body: page(`${O}/about/`) },
    'http://temotobox.com/': { status: 301, headers: { location: `${O}/` } },
    'http://temotobox.com/about/': { status: 301, headers: { location: `${O}/about/` } },
  }
}

async function run(overrides: Record<string, Route | null> = {}) {
  const routes: Record<string, Route | null> = { ...healthySite(), ...overrides }
  const requested: string[] = []
  const fetchImpl = async (input: unknown) => {
    const url = String(input)
    requested.push(url)
    const r = routes[url]
    if (!r) throw new TypeError('fetch failed')
    return new Response(r.body ?? '', { status: r.status ?? 200, headers: r.headers })
  }
  const result = await auditProduction({ fetchImpl: fetchImpl as typeof fetch })
  return { result, requested }
}

describe('production health audit (L-30)', () => {
  it('passes a healthy site', async () => {
    const { result } = await run()
    expect(result).toMatchObject({ status: 'ok', checked_pages: 2, problems: [] })
  })

  it('detects http:// served as 200 without a redirect (Issue #115)', async () => {
    const { result } = await run({ 'http://temotobox.com/': { body: page(`${O}/`) } })
    expect(result.status).toBe('problem')
    expect(result.problems).toHaveLength(1)
    expect(result.problems[0]).toContain('Always Use HTTPS')
  })

  it('detects a redirect that drops the path or is only temporary', async () => {
    const dropped = await run({
      'http://temotobox.com/about/': { status: 301, headers: { location: `${O}/` } },
    })
    const temporary = await run({
      'http://temotobox.com/': { status: 302, headers: { location: `${O}/` } },
    })
    expect(dropped.result.status).toBe('problem')
    expect(temporary.result.status).toBe('problem')
  })

  const brokenSites: Array<[string, string, Record<string, Route>]> = [
    ['missing page', '404', { [`${O}/about/`]: { status: 404 } }],
    [
      'foreign canonical',
      'canonical',
      { [`${O}/about/`]: { body: page('https://x.pages.dev/about/') } },
    ],
    [
      'meta noindex',
      'noindex',
      {
        [`${O}/about/`]: {
          body: page(`${O}/about/`, '<meta content="noindex" name="robots">'),
        },
      },
    ],
    [
      'header noindex',
      'noindex',
      {
        [`${O}/about/`]: {
          body: page(`${O}/about/`),
          headers: { 'x-robots-tag': 'noindex' },
        },
      },
    ],
    [
      'garbled characters',
      '文字化け',
      { [`${O}/about/`]: { body: page(`${O}/about/`) + 'リ\u0000アル' } },
    ],
    [
      'a third-party script injected by the CDN (L-32)',
      'Web Analytics',
      {
        [`${O}/about/`]: {
          body: page(
            `${O}/about/`,
            '<script defer src="https://static.cloudflareinsights.com/beacon.min.js/v1"></script>'
          ),
        },
      },
    ],
    [
      'googlebot noindex',
      'noindex',
      {
        [`${O}/about/`]: {
          body: page(`${O}/about/`, '<meta name="googlebot" content="noindex">'),
        },
      },
    ],
    [
      'broken child sitemap',
      '子 sitemap',
      {
        [`${O}/sitemap-index.xml`]: {
          body: `<loc>${O}/sitemap-0.xml</loc><loc>${O}/sitemap-1.xml</loc>`,
        },
        [`${O}/sitemap-1.xml`]: { status: 404 },
      },
    ],
    [
      'ads.txt of another publisher',
      'ads.txt',
      { [`${O}/ads.txt`]: { body: 'google.com, pub-1234567890123456, DIRECT, x' } },
    ],
    ['missing ads.txt', 'ads.txt', { [`${O}/ads.txt`]: { status: 404 } }],
    ['missing sitemap', '掲載URLが0件', { [`${O}/sitemap-index.xml`]: { status: 404 } }],
    [
      'blocked crawl',
      'クロール禁止',
      {
        [`${O}/robots.txt`]: {
          body: `User-agent: *\nDisallow: /\nSitemap: ${O}/sitemap-index.xml`,
        },
      },
    ],
  ]
  it.each(brokenSites)('detects %s', async (_name, expected, overrides) => {
    const { result } = await run(overrides)
    expect(result.status).toBe('problem')
    expect(result.problems.join('\n')).toContain(expected)
  })

  it('does not mistake a rule for one specific bot as a site-wide block', () => {
    expect(
      blocksAllCrawlers('User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nAllow: /')
    ).toBe(false)
    expect(blocksAllCrawlers('User-agent: BadBot\nUser-agent: *\nDisallow: /')).toBe(true)
    expect(blocksAllCrawlers('User-agent: *\nDisallow: /* # all')).toBe(true)
  })

  it('accepts own scripts and the planned AdSense / GA4 scripts', async () => {
    const { result } = await run({
      [`${O}/about/`]: {
        body: page(
          `${O}/about/`,
          '<script type="module" src="/_astro/a.js"></script>' +
            '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>' +
            '<script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script>'
        ),
      },
    })
    expect(result.status).toBe('ok')
  })

  it('requests pages like a browser so CDN injections are visible (L-32)', async () => {
    const accepts: string[] = []
    await auditProduction({
      fetchImpl: (async (_url: unknown, init?: RequestInit) => {
        accepts.push(new Headers(init?.headers).get('accept') ?? '')
        return new Response('')
      }) as typeof fetch,
    })
    expect(accepts.length).toBeGreaterThan(0)
    expect(accepts.every((a) => a.startsWith('text/html'))).toBe(true)
  })

  it('does not mistake max-image-preview:none for noindex', async () => {
    const { result } = await run({
      [O + '/about/']: {
        body: page(O + '/about/', '<meta name="robots" content="max-image-preview:none">'),
      },
    })
    expect(result.status).toBe('ok')
  })

  it('never copies response-controlled text into the output (L-12)', async () => {
    const { result } = await run({
      [O + '/sitemap-0.xml']: {
        body: '<loc>' + [O + '/', O + '/INJECTED', O + '/about/'].join('</loc><loc>') + '</loc>',
      },
      [O + '/about/']: { body: page('INJECTED canonical') },
      'http://temotobox.com/': {
        status: 302,
        headers: { location: 'https://INJECTED/' },
      },
    })
    expect(result.problems).toHaveLength(3)
    expect(JSON.stringify(result)).not.toContain('INJECTED')
  })

  it('never reports ok when the site cannot be reached', async () => {
    const { result } = await run({ [`${O}/about/`]: null })
    expect(result.status).toBe('unreachable')
    expect(result.unreachable.join('\n')).toContain('/about/')
  })

  it('does not fetch foreign origins listed in the sitemap', async () => {
    const { result, requested } = await run({
      [`${O}/sitemap-0.xml`]: {
        body: `<loc>${O}/</loc><loc>https://evil.example/</loc>`,
      },
    })
    expect(result.status).toBe('problem')
    expect(requested.some((u) => u.includes('evil.example'))).toBe(false)
  })
})

describe('local workspace warning (L-31)', () => {
  it('warns about uncommitted changes that may belong to another session', () => {
    const dirty = evaluateLocalWorkspace({
      branch: 'test/other-session',
      porcelain: ' M package.json\n?? tests/e2e/a11y.spec.ts\n',
    })
    expect(dirty.uncommitted_files).toBe(2)
    expect(dirty.warning).toContain('git worktree add')
  })

  it('stays silent on a clean tree', () => {
    expect(evaluateLocalWorkspace({ branch: 'feat/x', porcelain: '' }).warning).toBeNull()
  })
})
