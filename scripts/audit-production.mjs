#!/usr/bin/env node
/**
 * 本番サイト（https://temotobox.com）の公開状態監査（L-30 / Issue #115）
 *
 * リポジトリ内の監査では、Cloudflare 管理画面側の設定漏れや公開後の崩れを検知できない。
 * 実際の本番URLへ GET だけを行い、検索エンジン・AdSense から見える状態を検査する。
 * 通信できない場合は ok 扱いにせず unreachable として返す。
 * 結果は AI が読む ops:status に載るため、応答本文やヘッダの値は出力へ転記しない（L-12）。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const PRODUCTION_ORIGIN = 'https://temotobox.com'
// public/ads.txt と同じ公開識別子（秘密情報ではない）
const ADSENSE_SELLER_RE = /^google\.com,\s*pub-4827778511264098,\s*DIRECT/m
// 有効化したときに読み込む予定の外部スクリプト（AdSense / GA4）。これ以外は Cloudflare 側の自動差し込み等とみなす（L-32）
const EXPECTED_SCRIPT_HOSTS = new Set(['pagead2.googlesyndication.com', 'www.googletagmanager.com'])
const MAX_SITEMAPS = 5
const MAX_SITEMAP_URLS = 200
const SAFE_PATH_RE =
  /^\/(?:[a-z0-9][a-z0-9-]{0,60}\/){0,4}(?:[a-z0-9-]{1,60}\.xml)?$/

/** 自サイトの URL 規則に合うものだけを取得・表示の対象にする */
function isSafeOwnUrl(url, origin) {
  return url.startsWith(origin + '/') && SAFE_PATH_RE.test(url.slice(origin.length))
}

/** 全クローラー向け（User-agent: *）にサイト全体を禁止しているか */
export function blocksAllCrawlers(robotsTxt) {
  let agents = []
  let inRules = false
  for (const raw of String(robotsTxt).split(/\r?\n/)) {
    const matched = raw.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i)
    if (!matched) continue
    const key = matched[1].toLowerCase()
    const value = matched[2]
    if (key === 'user-agent') {
      if (inRules) agents = []
      inRules = false
      agents.push(value)
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true
      if (key === 'disallow' && (value === '/' || value === '/*') && agents.includes('*')) return true
    }
  }
  return false
}

function extractLocs(xml) {
  return [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1])
}

function findTag(html, tagName, attr, value) {
  const tags = String(html).match(new RegExp(`<${tagName}\\b[^>]*>`, 'gi')) || []
  const attrRe = new RegExp(`\\b${attr}=["']${value}["']`, 'i')
  return tags.find((t) => attrRe.test(t)) || null
}

function readAttr(tag, attr) {
  return tag?.match(new RegExp(`\\b${attr}=["']([^"']*)["']`, 'i'))?.[1] ?? null
}

/** 想定外の外部ホストから読み込まれるスクリプトの件数（URL は応答由来なので返さない） */
function countUnexpectedScripts(html, pageUrl) {
  const tags = String(html).match(/<script\b[^>]*>/gi) || []
  return tags.filter((tag) => {
    const src = readAttr(tag, 'src')
    if (!src) return false
    const resolved = URL.canParse(src, pageUrl) ? new URL(src, pageUrl) : null
    return (
      !resolved ||
      (resolved.origin !== new URL(pageUrl).origin && !EXPECTED_SCRIPT_HOSTS.has(resolved.hostname))
    )
  }).length
}

/** sitemap 掲載ページ1件を検査し、問題文の配列を返す */
export function inspectIndexablePage({ url, status, xRobotsTag = '', html = '' }) {
  if (status !== 200) {
    return [`${url}: sitemap 掲載URLが 200 ではなく ${status} を返す`]
  }
  const problems = []
  const canonical = readAttr(findTag(html, 'link', 'rel', 'canonical'), 'href')
  if (canonical !== url) {
    problems.push(`${url}: canonical が${canonical === null ? 'ない' : '自分自身を指していない'}`)
  }
  const directives = [
    readAttr(findTag(html, 'meta', 'name', 'robots'), 'content'),
    readAttr(findTag(html, 'meta', 'name', 'googlebot'), 'content'),
    xRobotsTag,
  ]
    .filter(Boolean)
    .flatMap((v) => v.toLowerCase().split(/[\s,]+/))
  if (directives.includes('noindex') || directives.includes('none')) {
    problems.push(`${url}: noindex が付いている`)
  }
  if (/[\u0000�]/.test(html)) {
    problems.push(`${url}: 文字化け（NUL または U+FFFD）が混入している`)
  }
  const unexpectedScripts = countUnexpectedScripts(html, url)
  if (unexpectedScripts > 0) {
    problems.push(
      `${url}: 想定外の外部スクリプトが ${unexpectedScripts} 件ある。Cloudflare の Web Analytics 自動差し込みが Disable か確認`
    )
  }
  return problems
}

/** http:// が同じパスの https:// へ恒久転送されるかを検査する */
export function inspectHttpsRedirect({ httpUrl, status, location }) {
  const expected = httpUrl.replace(/^http:/, 'https:')
  if ((status === 301 || status === 308) && location === expected) return []
  return [
    `${httpUrl}: https:// へ恒久転送されない（status ${status}, 転送先${location ? 'が不一致または一時転送' : 'なし'}）。Cloudflare の SSL/TLS > Edge Certificates > Always Use HTTPS を確認`,
  ]
}

export async function auditProduction({
  origin = PRODUCTION_ORIGIN,
  fetchImpl = fetch,
  timeoutMs = 8000,
} = {}) {
  const problems = []
  const unreachable = []

  const get = async (url) => {
    try {
      const res = await fetchImpl(url, {
        redirect: 'manual',
        // Cloudflare はブラウザ相当の Accept にだけスクリプトを差し込む（L-32）
        headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      return {
        status: res.status,
        location: res.headers.get('location'),
        xRobotsTag: res.headers.get('x-robots-tag') || '',
        html: await res.text(),
      }
    } catch (err) {
      unreachable.push(`${url}: ${err?.cause?.code || err?.name || 'fetch failed'}`)
      return null
    }
  }

  const [robots, ads, sitemapIndex] = await Promise.all([
    get(`${origin}/robots.txt`),
    get(`${origin}/ads.txt`),
    get(`${origin}/sitemap-index.xml`),
  ])

  if (robots) {
    if (
      robots.status !== 200 ||
      !robots.html.includes(`Sitemap: ${origin}/sitemap-index.xml`)
    ) {
      problems.push(`${origin}/robots.txt: 本番 sitemap の案内がない（status ${robots.status}）`)
    }
    if (blocksAllCrawlers(robots.html)) {
      problems.push(`${origin}/robots.txt: サイト全体がクロール禁止になっている`)
    }
  }
  if (ads && (ads.status !== 200 || !ADSENSE_SELLER_RE.test(ads.html))) {
    problems.push(`${origin}/ads.txt: AdSense の販売者行がない（status ${ads.status}）`)
  }

  let pageUrls = []
  if (sitemapIndex) {
    const maps = sitemapIndex.status === 200 ? extractLocs(sitemapIndex.html) : []
    // 取得先は本番オリジン内に限定する（sitemap の中身で外部へ通信しない）
    const sitemaps = await Promise.all(
      maps
        .filter((u) => isSafeOwnUrl(u, origin))
        .slice(0, MAX_SITEMAPS)
        .map(get)
    )
    const listed = sitemaps.flatMap((s) => (s?.status === 200 ? extractLocs(s.html) : []))
    const ownUrls = listed.filter((u) => isSafeOwnUrl(u, origin))
    if (ownUrls.length < listed.length) {
      problems.push(
        `sitemap: 本番以外のオリジンまたは想定外の形式のURLが ${listed.length - ownUrls.length} 件載っている`
      )
    }
    if (sitemaps.some((s) => s && s.status !== 200)) {
      problems.push('sitemap: 200 を返さない子 sitemap がある')
    }
    if (maps.length > MAX_SITEMAPS || ownUrls.length > MAX_SITEMAP_URLS) {
      problems.push('sitemap: 件数が監査の上限を超え、一部を検査できていない')
    }
    pageUrls = ownUrls.slice(0, MAX_SITEMAP_URLS)
    if (pageUrls.length === 0 && sitemaps.every(Boolean)) {
      problems.push(
        `${origin}/sitemap-index.xml: 掲載URLが0件（status ${sitemapIndex.status}）`
      )
    }
  }

  const pages = await Promise.all(
    pageUrls.map(async (url) => ({ url, res: await get(url) }))
  )
  for (const { url, res } of pages) {
    if (res) problems.push(...inspectIndexablePage({ url, ...res }))
  }

  // トップだけでなく下層ページも転送されることを確認する
  const deepUrl = pageUrls.find((u) => u !== `${origin}/`)
  const httpUrls = [`${origin}/`, ...(deepUrl ? [deepUrl] : [])].map((u) =>
    u.replace(/^https:/, 'http:')
  )
  for (const httpUrl of httpUrls) {
    const res = await get(httpUrl)
    if (res) problems.push(...inspectHttpsRedirect({ httpUrl, ...res }))
  }

  return {
    origin,
    status: problems.length > 0 ? 'problem' : unreachable.length > 0 ? 'unreachable' : 'ok',
    checked_pages: pages.filter((p) => p.res).length,
    problems,
    unreachable,
  }
}

function isDirectExecution() {
  if (!process.argv[1]) return false
  const selfPath = path.resolve(fileURLToPath(import.meta.url))
  const entryPath = path.resolve(process.argv[1])
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath
}

if (isDirectExecution()) {
  const result = await auditProduction()
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = result.status === 'ok' ? 0 : 1
}
