#!/usr/bin/env node
/**
 * 人間向け「やることリスト」ボード（L-25）
 *
 * AI は人間オーナーの GitHub アカウントで Issue / コメントを作成するため、GitHub は「自分自身の操作」として
 * 通知を出さない。そこで GitHub Actions（github-actions[bot]）が別アカウントとして
 *   - ピン留めIssue「やることリスト」を自動更新し、
 *   - 新しいやることが増えたときだけ @メンションで通知し、
 *   - 毎週土曜に週次データ共有Issueを起票する（#102 決定）。
 *
 * 信頼境界（L-12）: 対象は信頼済み作成者の Issue / 同一リポの PR のみ。転記するのはタイトルと番号だけで、
 * 本文やコメントは転記しない。
 *
 * Usage:
 *   node scripts/human-todo-board.mjs board    # ボード更新（新規項目があれば通知）
 *   node scripts/human-todo-board.mjs weekly   # 週次データ共有Issueを起票（同日分が無い場合のみ）
 */

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  OWNER,
  classifyPullRequestTrust,
  classifyStatusIssues,
  formatHumanActionQueueItem,
  githubGraphql,
  githubRequest,
  isTrustedAuthor,
} from './ops_github.mjs'

export const BOARD_LABEL = 'type:todo-board'
export const BOARD_TITLE = '[Human] あなたのやることリスト（自動更新）'
export const BOARD_LABELS = [BOARD_LABEL, 'origin:planned']
export const WEEKLY_TITLE_PREFIX = '[Human] 週次データ共有'
export const WEEKLY_LABELS = ['owner:human', 'type:seo-growth', 'origin:planned']

const KEYS_MARKER_RE = /<!--\s*todo-keys:\s*([^>]*?)\s*-->/
const DAY_MS = 24 * 60 * 60 * 1000

const KIND_ORDER = ['release_merge', 'decision_waiting', 'human_task', 'pr_merge']
const KIND_SECTIONS = {
  release_merge: {
    heading: '本番公開を決裁してマージする（dev ➔ main）',
    action: 'PRの内容を確認し、問題なければ「Merge」を押す（本番サイトに反映されます）',
  },
  decision_waiting: {
    heading: '判断を返信する',
    action: 'AIの提案コメントを読み、論点の番号ごとに方針をコメントで返信する',
  },
  human_task: {
    heading: '作業して結果をコメントし、Closeする',
    action: '本文の手順どおりに作業し、結果をコメントしてから Close する',
  },
  pr_merge: {
    heading: 'PRをマージする（作業ブランチ ➔ dev）',
    action: 'CI は全通過済み。内容を確認し、問題なければ「Merge」を押す',
  },
}

function hasLabel(item, name) {
  return (item.labels || []).some(
    (l) => (typeof l === 'string' ? l : l.name) === name
  )
}

function priorityRank(item) {
  if (hasLabel(item, 'priority:p0')) return 0
  if (hasLabel(item, 'priority:p1')) return 1
  if (hasLabel(item, 'priority:p2')) return 2
  return 3
}

function daysSince(iso, nowMs) {
  const t = Date.parse(iso || '')
  return Number.isNaN(t) ? null : Number(((nowMs - t) / DAY_MS).toFixed(1))
}

export function collectHumanTodos({ openIssues = [], pulls = [], nowMs = Date.now() } = {}) {
  const { humanActionQueue } = classifyStatusIssues(openIssues, [], nowMs)

  const issueItems = humanActionQueue
    .filter((i) => !hasLabel(i, BOARD_LABEL))
    .map((i) => {
      const q = formatHumanActionQueueItem(i, { nowMs })
      return {
        key: `issue-${i.number}`,
        kind: q.queue_kind,
        number: i.number,
        title: q.title,
        waiting_days: q.waiting_days,
        rank: priorityRank(i),
      }
    })

  const prItems = (pulls || [])
    .filter(
      (p) =>
        classifyPullRequestTrust(p) === 'trusted' &&
        !p.draft &&
        ['dev', 'main'].includes(p.base?.ref)
    )
    .map((p) => ({
      key: `pr-${p.number}`,
      kind: p.base.ref === 'main' ? 'release_merge' : 'pr_merge',
      number: p.number,
      title: p.title,
      waiting_days: daysSince(p.updated_at || p.created_at, nowMs),
      rank: 1,
    }))

  return [...issueItems, ...prItems].sort(
    (a, b) =>
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      a.rank - b.rank ||
      (b.waiting_days ?? 0) - (a.waiting_days ?? 0) ||
      a.number - b.number
  )
}

function formatJst(nowMs) {
  const d = new Date(nowMs + 9 * 60 * 60 * 1000)
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} JST`
}

export function jstDateString(nowMs = Date.now()) {
  return new Date(nowMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function itemLine(item) {
  const waiting = item.waiting_days == null ? '' : `（待ち ${item.waiting_days}日）`
  return `- #${item.number} ${item.title ?? ''}${waiting}`
}

export function renderBoardBody(items = [], { nowMs = Date.now() } = {}) {
  const lines = [
    `> このIssueは github-actions[bot] が自動更新します。ここでの作業は不要です。各リンク先で対応すると、次の更新で一覧から消えます。`,
    `> 新しいやることが増えたときだけ、コメントであなたにメンション通知します。`,
    '',
    `**最終更新**: ${formatJst(nowMs)}　**合計**: ${items.length} 件`,
    '',
  ]

  if (items.length === 0) {
    lines.push('### いまやることはありません', '', 'AIチームが作業中です。必要になったら通知します。', '')
  } else {
    for (const kind of KIND_ORDER) {
      const group = items.filter((i) => i.kind === kind)
      if (group.length === 0) continue
      const section = KIND_SECTIONS[kind]
      lines.push(`### ${section.heading}（${group.length}件）`, '', `やること: ${section.action}`, '')
      for (const item of group) lines.push(itemLine(item))
      lines.push('')
    }
  }

  lines.push(`<!-- todo-keys: ${items.map((i) => i.key).join(',')} -->`)
  return lines.join('\n')
}

export function parseBoardKeys(body = '') {
  const m = String(body || '').match(KEYS_MARKER_RE)
  if (!m || !m[1].trim()) return []
  return m[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function findNewItems(previousKeys = [], items = []) {
  const prev = new Set(previousKeys)
  return items.filter((i) => !prev.has(i.key))
}

export function renderNotificationComment(newItems = [], { mention = OWNER } = {}) {
  return [
    `@${mention} 新しいやることが ${newItems.length} 件増えました。`,
    '',
    ...newItems.map((i) => `- ${KIND_SECTIONS[i.kind]?.heading ?? ''}: #${i.number} ${i.title ?? ''}`),
  ].join('\n')
}

export function selectBoardIssue(openIssues = []) {
  return (
    (openIssues || [])
      .filter((i) => !i.pull_request && hasLabel(i, BOARD_LABEL) && isTrustedAuthor(i))
      .sort((a, b) => a.number - b.number)[0] || null
  )
}

export function weeklyTitle(nowMs = Date.now()) {
  return `${WEEKLY_TITLE_PREFIX} ${jstDateString(nowMs)}（土曜・3分）`
}

export function renderWeeklyBody() {
  return [
    '毎週土曜・3分のデータ共有です（#102 で決定）。下の書式で数字をコメントし、このIssueを Close してください。',
    'AIが `docs/METRICS_LOG.md` に記録し、改善が必要なページを判断します。数字がほぼ0でも、そのまま0と書いて Close してOKです。',
    '',
    '### 手順（Google Search Console）',
    '1. https://search.google.com/search-console を開き、プロパティ `temotobox.com` を選ぶ',
    '2. 左メニュー「検索パフォーマンス」を開き、期間を「過去28日間」にする',
    '3. 上部の4つの数字と、「クエリ」タブの上位3件を書き写す',
    '4. 左メニュー「ページ」（インデックス作成）で「登録済み」の数を書き写す',
    '',
    '### コメントの書式（コピーして数字を埋める）',
    '```text',
    '表示回数:',
    'クリック数:',
    '平均CTR:',
    '平均掲載順位:',
    '登録済みページ数:',
    '上位クエリ（最大3件）:',
    '気づいたこと（任意）:',
    '```',
  ].join('\n')
}

async function fetchOpenState() {
  const [openIssues, pulls] = await Promise.all([
    githubRequest('/issues?state=open&per_page=100'),
    githubRequest('/pulls?state=open&per_page=50'),
  ])
  return { openIssues, pulls }
}

async function tryPinIssue(nodeId) {
  try {
    await githubGraphql(
      'mutation($id: ID!) { pinIssue(input: { issueId: $id }) { issue { number } } }',
      { id: nodeId }
    )
    return true
  } catch (err) {
    console.warn(`[todo-board] Pin skipped: ${err.message}`)
    return false
  }
}

export async function runBoard(nowMs = Date.now()) {
  const { openIssues, pulls } = await fetchOpenState()
  const items = collectHumanTodos({ openIssues, pulls, nowMs })
  const body = renderBoardBody(items, { nowMs })
  let board = selectBoardIssue(openIssues)
  let previousKeys = []

  if (!board) {
    board = await githubRequest('/issues', 'POST', {
      title: BOARD_TITLE,
      body,
      labels: BOARD_LABELS,
    })
    await tryPinIssue(board.node_id)
  } else {
    previousKeys = parseBoardKeys(board.body)
    const unchanged =
      previousKeys.join(',') === items.map((i) => i.key).join(',') &&
      (board.title === BOARD_TITLE)
    // 待ち日数の表示だけが変わる更新は日次 cron でまとめて反映し、イベントごとの無駄な編集を避ける
    if (!unchanged || process.env.GITHUB_EVENT_NAME === 'schedule' || process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
      await githubRequest(`/issues/${board.number}`, 'PATCH', { title: BOARD_TITLE, body })
    }
  }

  const newItems = findNewItems(previousKeys, items)
  if (newItems.length > 0) {
    await githubRequest(`/issues/${board.number}/comments`, 'POST', {
      body: renderNotificationComment(newItems),
    })
  }

  console.log(
    JSON.stringify({ board: board.number, items: items.length, notified: newItems.length }, null, 2)
  )
}

export async function runWeekly(nowMs = Date.now()) {
  const title = weeklyTitle(nowMs)
  const openIssues = await githubRequest('/issues?state=open&per_page=100')
  const exists = openIssues.some(
    (i) => !i.pull_request && isTrustedAuthor(i) && i.title === title
  )
  if (exists) {
    console.log(`[todo-board] Weekly issue already exists: ${title}`)
    return
  }
  const issue = await githubRequest('/issues', 'POST', {
    title,
    body: renderWeeklyBody(),
    labels: WEEKLY_LABELS,
  })
  console.log(`[todo-board] Created weekly issue #${issue.number}`)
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
  const mode = process.argv[2]
  const run = mode === 'weekly' ? runWeekly : mode === 'board' ? runBoard : null
  if (!run) {
    console.error('Usage: human-todo-board.mjs <board|weekly>')
    process.exit(1)
  }
  run().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
