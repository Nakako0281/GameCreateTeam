#!/usr/bin/env node
/**
 * Search Console の週次スナップショット（docs/gsc-snapshots.json）の検査と分析（L-35）。
 *
 * 「登録済み16」という件数だけを記録すると、公開16ページとたまたま同じ数だったときに
 * 未登録ページを見落とす。登録済みは URL 一覧で記録し、公開ページと機械的に突き合わせる。
 *
 *   npm run ops:gsc     最新スナップショットの未登録ページ・前回差・改善条件（#102）を表示
 *
 * 外部通信はしない。検査（auditGscSnapshots）は audit:memory から呼ばれる。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SNAPSHOT_FILE = 'docs/gsc-snapshots.json'
const ORIGIN = 'https://temotobox.com'
const FIXED_PATHS = ['/', '/about/', '/contact/', '/privacy/', '/terms/', '/photo-location-trials/']
const OWN_URL_RE = /^https?:\/\/temotobox\.com\/[\w\-/.]*$/
const isCount = (n) => Number.isInteger(n) && n >= 0
const isDate = (d) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') &&
  !Number.isNaN(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d

// 公開リポジトリに載るため、想定外の項目（アカウント名など）は受け付けない
const ALLOWED_KEYS = {
  snapshot: ['date', 'window_days', 'data_range', 'totals', 'pages', 'queries', 'index'],
  totals: ['clicks', 'impressions', 'ctr_percent', 'position'],
  pages: ['url', 'clicks', 'impressions', 'position'],
  queries: ['query', 'clicks', 'impressions', 'position', 'peak_day_impressions'],
  index: [
    'as_of',
    'published_urls',
    'registered_count',
    'registered_urls',
    'not_registered_count',
    'not_registered',
  ],
  not_registered: ['reason', 'count', 'urls'],
}

/** 公開ページの正規URL一覧を src/data/tools.ts から作る */
export function publishedUrls(toolsSource) {
  const slugs = [
    ...String(toolsSource).matchAll(/slug:\s*'([\w-]+)'[\s\S]*?status:\s*'(\w+)'/g),
  ]
    .filter((m) => m[2] === 'published')
    .map((m) => m[1])
  return [...FIXED_PATHS, ...slugs.map((s) => `/tools/${s}/`)].map((p) => ORIGIN + p)
}

// 合計だけを見ると、1日に集中した表示を需要と読み違える（L-38）
const PEAK_REQUIRED_FROM = '2026-12-22'
const PEAK_MIN_IMPRESSIONS = 10

function validateSnapshot(s) {
  const errors = []
  const list = (v) => (Array.isArray(v) ? v : [])
  const index = s?.index ?? {}
  const registered = list(index.registered_urls)
  const groups = list(index.not_registered)
  const notRegistered = groups.flatMap((g) => list(g?.urls))

  const checkKeys = (name, obj) => {
    const extra = Object.keys(obj ?? {}).filter((k) => !ALLOWED_KEYS[name].includes(k))
    if (extra.length > 0) errors.push(`has an unexpected key in ${name}: ${extra.join(', ')}`)
  }
  checkKeys('snapshot', s)
  checkKeys('totals', s?.totals)
  checkKeys('index', s?.index)
  for (const name of ['pages', 'queries']) {
    for (const r of list(s?.[name])) {
      checkKeys(name, r)
      if (!isCount(r?.clicks) || !isCount(r?.impressions) || !Number.isFinite(r?.position)) {
        errors.push(`${name} has a row without numeric clicks, impressions and position`)
      }
    }
  }

  for (const q of list(s?.queries)) {
    const peak = q?.peak_day_impressions
    if (peak === undefined) {
      if (s?.date >= PEAK_REQUIRED_FROM && q?.impressions >= PEAK_MIN_IMPRESSIONS) {
        errors.push(`queries "${q.query}" needs peak_day_impressions; check the daily breakdown`)
      }
    } else if (!isCount(peak) || peak > q.impressions) {
      errors.push(`queries "${q.query}" has an invalid peak_day_impressions`)
    }
  }

  if (!isDate(s?.date)) errors.push('date is not a valid YYYY-MM-DD')
  if (!isDate(index.as_of)) errors.push('index.as_of is not a valid YYYY-MM-DD')
  for (const key of ['clicks', 'impressions']) {
    if (!isCount(s?.totals?.[key])) errors.push(`totals.${key} is missing`)
  }
  if (list(s?.pages).length === 0 && s?.totals?.impressions > 0) errors.push('pages is missing')

  // 件数だけの記録を認めず、一覧と件数を一致させる
  if (!Array.isArray(index.registered_urls)) {
    errors.push('index.registered_urls is missing; record the URL list, not only the count')
  } else if (registered.length !== index.registered_count) {
    errors.push(
      `index.registered_count is ${index.registered_count} but ${registered.length} URLs are listed`
    )
  }
  let sum = 0
  for (const g of groups) {
    checkKeys('not_registered', g)
    if (!g?.reason || !isCount(g?.count)) {
      errors.push('index.not_registered needs a reason and a count for each group')
    } else if (list(g.urls).length > g.count) {
      errors.push(`index.not_registered "${g.reason}" lists more URLs than its count`)
    }
    sum += g?.count ?? 0
  }
  if (sum !== index.not_registered_count) {
    errors.push(`index.not_registered_count is ${index.not_registered_count} but groups sum to ${sum}`)
  }
  const indexed = [...registered, ...notRegistered]
  if (new Set(indexed).size !== indexed.length) errors.push('index lists the same URL twice')

  // 公開ページは「登録済み」か「理由つきの未登録」のどちらかに必ず載せる
  const published = list(index.published_urls)
  if (published.length === 0) errors.push('index.published_urls is missing')
  for (const url of published.filter((u) => !indexed.includes(u))) {
    errors.push(`${url} is published but neither registered nor listed with a reason`)
  }

  const urls = [...indexed, ...published, ...list(s?.pages).map((p) => p?.url)]
  if (urls.some((u) => !OWN_URL_RE.test(u ?? ''))) errors.push('contains a URL outside temotobox.com')
  return errors
}

/** 週次表（| **Week N** (YYYY-MM-DD) | ...）の行を取り出す */
function weeklyRows(metricsText) {
  // 自律度KPIの表も「Week N」で始まるため、週次データの節だけを見る
  const section = String(metricsText).split(/^## /m).find((t) => t.startsWith('週次データ記録テーブル'))
  return (section ?? '')
    .split(/\r?\n/)
    .filter((line) => /^\|\s*\*\*Week \d+/.test(line))
    .map((line) => {
      const cells = line.split('|').map((c) => c.trim())
      return {
        label: cells[1],
        date: cells[1].match(/\((\d{4}-\d{2}-\d{2})\)/)?.[1],
        impressions: cells[4] ?? '',
        clicks: cells[5] ?? '',
      }
    })
}

/** スナップショットの構造と、週次表との一致を検査してエラー文を返す */
export function auditGscSnapshots({ snapshotText, metricsText = '' }) {
  if (snapshotText == null) return [`[GSC] Missing ${SNAPSHOT_FILE}`]
  let list
  try {
    list = JSON.parse(snapshotText)
  } catch {
    return [`[GSC] ${SNAPSHOT_FILE} is not valid JSON`]
  }
  if (!Array.isArray(list) || list.length === 0) return [`[GSC] ${SNAPSHOT_FILE} has no snapshots`]

  const errors = []
  if (snapshotText.includes('@')) {
    errors.push(`[GSC] ${SNAPSHOT_FILE} contains "@"; never record account names or emails`)
  }
  for (const s of list) {
    errors.push(...validateSnapshot(s).map((e) => `[GSC] ${SNAPSHOT_FILE} (${s?.date}) ${e}`))
  }
  const dates = list.map((s) => s?.date)
  if (dates.some((d, i) => i > 0 && !(d > dates[i - 1]))) {
    errors.push(`[GSC] ${SNAPSHOT_FILE} must be in ascending date order without duplicates`)
  }

  // スナップショット導入後の週次行は、同じ日の記録と一致するか「未取得」でなければならない
  for (const row of weeklyRows(metricsText)) {
    if (!row.date) {
      errors.push(`[GSC] docs/METRICS_LOG.md row "${row.label}" needs a date like (2026-12-13)`)
      continue
    }
    if (row.date < dates[0] || row.impressions.startsWith('未取得')) continue
    const s = list.find((x) => x?.date === row.date)
    if (!s) {
      errors.push(
        `[GSC] docs/METRICS_LOG.md (${row.date}) has no snapshot in ${SNAPSHOT_FILE}; add it or write 未取得`
      )
    } else if (
      row.impressions !== String(s.totals?.impressions) ||
      row.clicks !== String(s.totals?.clicks)
    ) {
      errors.push(`[GSC] docs/METRICS_LOG.md (${row.date}) does not match ${SNAPSHOT_FILE}`)
    }
  }
  return errors
}

/** 最新の記録のあとに公開されたページ（次の記録で加える）。失敗にはせず警告だけ返す */
export function findUncoveredPages(snapshotText, toolsSource) {
  const covered = JSON.parse(snapshotText).at(-1).index.published_urls
  return publishedUrls(toolsSource)
    .filter((url) => !covered.includes(url))
    .map((url) => `[GSC Warning] ${url} is not in the latest snapshot; include it next time`)
}

/** http と https の行を正規URLへ合算する（順位は表示回数で加重平均） */
function mergeByCanonical(pages) {
  const map = new Map()
  for (const p of pages) {
    const url = p.url.replace(/^http:/, 'https:')
    const m = map.get(url) ?? { url, clicks: 0, impressions: 0, weighted: 0 }
    m.clicks += p.clicks
    m.impressions += p.impressions
    m.weighted += p.position * p.impressions
    map.set(url, m)
  }
  return [...map.values()].map(({ weighted, ...m }) => ({
    ...m,
    position: m.impressions ? weighted / m.impressions : null,
  }))
}

/** 需要の根拠にしてはいけない検索語と、その理由（L-38） */
export function findWeakDemandQueries(queries = []) {
  return queries
    .filter((q) => q.impressions >= PEAK_MIN_IMPRESSIONS)
    .map((q) => {
      const reasons = []
      if (q.peak_day_impressions === undefined) reasons.push('日別の内訳が未確認')
      else if (q.peak_day_impressions / q.impressions >= 0.5) {
        reasons.push(`${q.impressions}回のうち${q.peak_day_impressions}回が1日に集中`)
      }
      if (q.position > 50) reasons.push('51位以下で、見た人がいるとは限らない')
      return { query: q.query, reasons }
    })
    .filter((q) => q.reasons.length > 0)
}

/** 未登録ページ・前回差・#102 で合意した改善条件の該当ページを求める */
export function analyzeSnapshot(current, previous, published) {
  const registered = new Set(current.index.registered_urls)
  const reasonOf = (url) =>
    current.index.not_registered.find((g) => g.urls?.includes(url))?.reason ?? '理由未記録'
  const prevRegistered = previous && new Set(previous.index.registered_urls)
  const pages = mergeByCanonical(current.pages)

  return {
    date: current.date,
    index_as_of: current.index.as_of ?? null,
    published_count: published.length,
    published_registered_count: published.filter((u) => registered.has(u)).length,
    published_not_registered: published
      .filter((u) => !registered.has(u))
      .map((url) => ({ url, reason: reasonOf(url) })),
    registered_but_not_published: [...registered].filter((u) => !published.includes(u)),
    newly_registered: prevRegistered ? [...registered].filter((u) => !prevRegistered.has(u)) : null,
    dropped_from_index: prevRegistered ? [...prevRegistered].filter((u) => !registered.has(u)) : null,
    change: previous && {
      since: previous.date,
      impressions: current.totals.impressions - previous.totals.impressions,
      clicks: current.totals.clicks - previous.totals.clicks,
    },
    weak_demand_queries: findWeakDemandQueries(current.queries),
    // #102: 表示100回以上かつ 4〜15位
    ranking_candidates: pages.filter(
      (p) => p.impressions >= 100 && p.position >= 4 && p.position <= 15
    ),
    // #102: 表示300回以上かつ 1〜10位で CTR 2%未満（1〜3位は 5%未満）
    ctr_candidates: pages.filter(
      (p) =>
        p.impressions >= 300 &&
        p.position <= 10 &&
        p.clicks / p.impressions < (p.position <= 3 ? 0.05 : 0.02)
    ),
  }
}

const self = path.resolve(fileURLToPath(import.meta.url))
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === self.toLowerCase()) {
  const snapshotText = fs.readFileSync(SNAPSHOT_FILE, 'utf-8')
  const errors = auditGscSnapshots({
    snapshotText,
    metricsText: fs.readFileSync('docs/METRICS_LOG.md', 'utf-8'),
  })
  if (errors.length > 0) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
  const list = JSON.parse(snapshotText)
  const published = publishedUrls(fs.readFileSync('src/data/tools.ts', 'utf-8'))
  console.log(JSON.stringify(analyzeSnapshot(list.at(-1), list.at(-2), published), null, 2))
}
