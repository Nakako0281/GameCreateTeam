import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  SNAPSHOT_FILE,
  analyzeSnapshot,
  auditGscSnapshots,
  findUncoveredPages,
  findWeakDemandQueries,
  publishedUrls,
} from '../../scripts/gsc-report.mjs'

const O = 'https://temotobox.com'

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    date: '2026-12-13',
    totals: { clicks: 2, impressions: 59 },
    pages: [{ url: `${O}/`, clicks: 1, impressions: 2, position: 2 }],
    index: {
      as_of: '2026-12-07',
      published_urls: [`${O}/`, `${O}/about/`],
      registered_count: 2,
      registered_urls: [`${O}/`, 'http://temotobox.com/about/'],
      not_registered_count: 1,
      not_registered: [{ reason: 'クロール済み', count: 1, urls: [`${O}/about/`] }],
    },
    ...overrides,
  }
}
const row = (date: string, impressions: string, clicks: string) =>
  `| **Week 5** (${date}) | 11本 | 公開済 | ${impressions} | ${clicks} | - | 0円 | メモ |`
const audit = (list: unknown[], metricsText = '') =>
  auditGscSnapshots({
    snapshotText: JSON.stringify(list),
    metricsText: `## 週次データ記録テーブル\n${metricsText}\n## 自律度KPI\n| **Week 1** (別の表) |`,
  })

describe('検索語を需要の根拠にしてよいか（L-38）', () => {
  const q = (over = {}) => ({ query: 'pdf 丁合', clicks: 0, impressions: 39, position: 20, ...over })

  it('1日に集中した語・日別を見ていない語・順位の低い語に警告する', () => {
    const reasons = (over: object) => findWeakDemandQueries([q(over)])[0]?.reasons.join()
    expect(reasons({ peak_day_impressions: 38 })).toContain('39回のうち38回が1日に集中')
    expect(reasons({})).toContain('未確認')
    expect(reasons({ peak_day_impressions: 3, position: 83.5 })).toContain('51位以下')
    expect(findWeakDemandQueries([q({ peak_day_impressions: 3 })])).toEqual([])
    expect(findWeakDemandQueries([q({ impressions: 9 })])).toEqual([])
  })

  it('2026-12-22 以降の記録では、日別の最大値がないと失敗する', () => {
    const at = (date: string, query: object) => audit([{ ...snapshot(), date, queries: [query] }]).join()
    expect(at('2026-12-27', q())).toContain('needs peak_day_impressions')
    expect(at('2026-12-27', q({ peak_day_impressions: 3 }))).toBe('')
    expect(at('2026-12-27', q({ peak_day_impressions: 40 }))).toContain('invalid')
    expect(at('2026-12-20', q())).toBe('')
  })
})

describe('auditGscSnapshots（L-35）', () => {
  it('リポジトリの実データが検査を通る', () => {
    expect(
      auditGscSnapshots({
        snapshotText: fs.readFileSync(SNAPSHOT_FILE, 'utf-8'),
        metricsText: fs.readFileSync('docs/METRICS_LOG.md', 'utf-8'),
      })
    ).toEqual([])
  })

  it('登録済みを件数だけで記録すると失敗する', () => {
    const s = snapshot()
    const index = { ...s.index, registered_urls: undefined }
    expect(audit([{ ...s, index }]).join()).toContain('record the URL list')
  })

  it('件数と一覧の食い違い、重複、自サイト以外のURLを検出する', () => {
    const s = snapshot()
    expect(audit([{ ...s, index: { ...s.index, registered_count: 16 } }]).join()).toContain('16')
    expect(
      audit([{ ...s, index: { ...s.index, registered_urls: [`${O}/`, `${O}/`] } }]).join()
    ).toContain('same URL twice')
    const pages = [{ url: 'https://example.com/', clicks: 0, impressions: 1, position: 1 }]
    expect(audit([{ ...s, pages }]).join()).toContain('outside')
  })

  it('公開ページが登録済みにも未登録にも載っていなければ失敗する', () => {
    const s = snapshot()
    const not_registered = [{ reason: 'クロール済み', count: 1 }]
    expect(audit([{ ...s, index: { ...s.index, not_registered } }]).join()).toContain(
      `${O}/about/ is published but neither`
    )
  })

  it('想定外の項目・実在しない日付・数値の欠落を検出する', () => {
    const s = snapshot()
    expect(audit([snapshot({ account: 'Taro' })]).join()).toContain('unexpected key')
    expect(audit([snapshot({ date: '2026-99-99' })]).join()).toContain('date is not')
    expect(audit([{ ...s, index: { ...s.index, as_of: 'いつか' } }]).join()).toContain('as_of')
    expect(audit([snapshot({ pages: [{ url: `${O}/` }] })]).join()).toContain('numeric')
  })

  it('列が欠けた行や全角括弧の日付は、例外や読み飛ばしにせずエラーにする', () => {
    expect(audit([snapshot()], '| **Week 5** (2026-12-13) |').join()).toContain('does not match')
    expect(audit([snapshot()], row('2026-12-13', '1', '1').replace('(', '（')).join()).toContain(
      'needs a date'
    )
  })

  it('メールアドレスの混入、壊れたJSON、ファイル欠落を検出する', () => {
    expect(audit([snapshot({ note: 'someone@example.com' })]).join()).toContain('"@"')
    expect(auditGscSnapshots({ snapshotText: '{' })).toHaveLength(1)
    expect(auditGscSnapshots({ snapshotText: null })).toHaveLength(1)
  })

  it('週次表の数字は同じ日の記録と一致するか「未取得」でなければならない', () => {
    expect(audit([snapshot()], row('2026-12-13', '59', '2'))).toEqual([])
    expect(audit([snapshot()], row('2026-12-13', '60', '2')).join()).toContain('does not match')
    expect(audit([snapshot()], row('2026-12-21', '80', '3')).join()).toContain('no snapshot')
    expect(audit([snapshot()], row('2026-12-21', '未取得', '未取得'))).toEqual([])
    // 導入前の行は対象外
    expect(audit([snapshot()], row('2026-12-12', '53', '2'))).toEqual([])
  })
})

describe('analyzeSnapshot', () => {
  it('件数が公開ページ数と同じでも、未登録の公開ページを見つける', () => {
    const r = analyzeSnapshot(snapshot(), undefined, [`${O}/`, `${O}/about/`])
    expect(r.published_registered_count).toBe(1)
    expect(r.published_not_registered).toEqual([{ url: `${O}/about/`, reason: 'クロール済み' }])
    expect(r.registered_but_not_published).toEqual(['http://temotobox.com/about/'])
  })

  it('前回から外れたページと増えたページを示す', () => {
    const prev = snapshot({ date: '2026-12-06', totals: { clicks: 0, impressions: 50 } })
    const cur = snapshot({
      index: { registered_count: 1, registered_urls: [`${O}/about/`], not_registered: [] },
    })
    const r = analyzeSnapshot(cur, prev, [`${O}/`, `${O}/about/`])
    expect(r.newly_registered).toEqual([`${O}/about/`])
    expect(r.dropped_from_index).toContain(`${O}/`)
    expect(r.change).toEqual({ since: '2026-12-06', impressions: 9, clicks: 2 })
  })

  it('http と https を合算して #102 の改善条件を判定する', () => {
    const pages = [
      { url: `${O}/a/`, clicks: 1, impressions: 60, position: 5 },
      { url: 'http://temotobox.com/a/', clicks: 0, impressions: 40, position: 10 },
      { url: `${O}/b/`, clicks: 3, impressions: 300, position: 9 },
      { url: `${O}/c/`, clicks: 0, impressions: 99, position: 5 },
    ]
    const r = analyzeSnapshot(snapshot({ pages }), undefined, [])
    expect(r.ranking_candidates.map((p) => p.url)).toEqual([`${O}/a/`, `${O}/b/`])
    expect(r.ranking_candidates[0].position).toBe(7)
    expect(r.ctr_candidates.map((p) => p.url)).toEqual([`${O}/b/`])
  })
})

describe('公開ページ一覧', () => {
  const tools = "slug: 'a-tool', status: 'published',\n slug: 'b-tool', status: 'planned',"

  it('公開中ツールと固定ページだけを返す', () => {
    const urls = publishedUrls(tools)
    expect(urls).toContain(`${O}/`)
    expect(urls).toContain(`${O}/tools/a-tool/`)
    expect(urls).not.toContain(`${O}/tools/b-tool/`)
  })

  it('記録後に公開したページは警告にとどめる', () => {
    const warnings = findUncoveredPages(JSON.stringify([snapshot()]), tools)
    expect(warnings.join()).toContain('/tools/a-tool/')
    expect(warnings.join()).not.toContain(`${O}/about/`)
  })
})
