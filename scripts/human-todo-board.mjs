#!/usr/bin/env node
/**
 * 人間向け「やることリスト」ボード（L-25）
 *
 * AI は人間オーナーの GitHub アカウントで Issue / コメントを作成するため、GitHub は「自分自身の操作」として
 * 通知を出さない。そこで GitHub Actions（github-actions[bot]）が別アカウントとして
 *   - ピン留めIssue「やることリスト」を自動更新し、
 *   - 新しいやることが増えたときだけ @メンションで通知する。
 *
 * 信頼境界（L-12）: 対象は信頼済み作成者の Issue / 同一リポの PR のみ。転記するのはタイトルと番号だけで、
 * 本文やコメントは転記しない。
 *
 * Usage:
 *   node scripts/human-todo-board.mjs board             # ボード更新（新規項目があれば通知）
 *   node scripts/human-todo-board.mjs progress [--dry-run]  # docs/progress.json の進捗表を先頭に載せる（AI が日次で実行）
 *
 * 進捗表はマージを待たずに見せるため、AI が直接ボードへ書き、board の更新では消さずに引き継ぐ。
 */

import fs from 'node:fs'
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

const KEYS_MARKER_RE = /<!--\s*todo-keys:\s*([^>]*?)\s*-->/
const DAY_MS = 24 * 60 * 60 * 1000
const PROGRESS_START = '<!-- progress:start -->'
const PROGRESS_END = '<!-- progress:end -->'
const PROGRESS_FILE = fileURLToPath(new URL('../docs/progress.json', import.meta.url))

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

function percent(done, total) {
  if (!(total > 0) || !(done >= 0)) throw new Error(`Invalid progress: ${done} / ${total}`)
  return Math.min(100, Math.floor((done / total) * 100))
}

function progressBar(pct) {
  const filled = Math.floor(pct / 10)
  return `${'█'.repeat(filled)}${'░'.repeat(10 - filled)} ${pct}%`
}

function daysBetween(from, to) {
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS
  if (Number.isNaN(days)) throw new Error(`Invalid date: ${from} / ${to}`)
  return Math.round(days)
}

/** 人間向けの進捗表。割合は docs/progress.json の実数からだけ計算し、段階を平均した「全体で何%」は出さない */
export function renderProgressBlock(data, { nowMs = Date.now() } = {}) {
  const today = jstDateString(nowMs)
  const { goal, metrics, stages, recent } = data
  const totalDays = daysBetween(goal.start, goal.deadline)
  const elapsed = Math.min(totalDays, Math.max(0, daysBetween(goal.start, today)))
  const doneStages = stages.filter((s) => s.done >= s.total).length
  return [
    PROGRESS_START,
    `## 目標までの進み具合（${data.updated} 時点）`,
    '',
    `**目標**: ${goal.label}（${goal.deadline} まで・**残り${totalDays - elapsed}日**）　**${stages.length}段階のうち${doneStages}つ完了**`,
    '',
    '| 数字 | いま | 目標 | 進み具合 |',
    '| :--- | ---: | ---: | :--- |',
    `| 期間 | ${elapsed}日 | ${totalDays}日 | ${progressBar(percent(elapsed, totalDays))} |`,
    ...metrics.map(
      (m) =>
        `| ${m.label}（${m.as_of} 時点） | ${m.value}${m.unit} | ${m.target}${m.unit} | ${progressBar(percent(m.value, m.target))} |`
    ),
    '',
    '| 段階 | 進み具合 | いつまで | 待っているもの |',
    '| :--- | :--- | :--- | :--- |',
    ...stages.map((s, i) => {
      const finished = s.done >= s.total
      const late = !finished && s.due < today ? '（**遅れ**）' : ''
      return `| ${i + 1}. ${s.label} | ${progressBar(percent(s.done, s.total))}（${s.done}/${s.total}${s.unit}） | ${finished ? '完了' : `${s.due}${late}`} | ${finished ? '' : s.waiting} |`
    }),
    '',
    '**直近でしたこと**',
    ...recent.map((r) => `- ${r}`),
    '',
    PROGRESS_END,
  ].join('\n')
}

export function extractProgressBlock(body = '') {
  const text = String(body || '')
  const start = text.indexOf(PROGRESS_START)
  const end = text.indexOf(PROGRESS_END, start)
  return start === -1 || end === -1 ? '' : text.slice(start, end + PROGRESS_END.length)
}

export function withProgressBlock(body = '', block = '') {
  const current = extractProgressBlock(body)
  const rest = (current ? String(body).replace(current, () => '') : String(body || '')).trimStart()
  return block ? `${block}\n\n${rest}` : rest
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
  let board = selectBoardIssue(openIssues)
  const body = withProgressBlock(
    renderBoardBody(items, { nowMs }),
    extractProgressBlock(board?.body)
  )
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

export async function runProgress({ dryRun = false, nowMs = Date.now() } = {}) {
  const block = renderProgressBlock(JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8')), { nowMs })
  if (dryRun) {
    console.log(block)
    return
  }
  const board = selectBoardIssue(await githubRequest('/issues?state=open&per_page=100'))
  if (!board) throw new Error('やることリストの Issue が見つかりません。')
  await githubRequest(`/issues/${board.number}`, 'PATCH', {
    body: withProgressBlock(board.body, block),
  })
  console.log(JSON.stringify({ board: board.number, progress_updated: true }, null, 2))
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
  const commands = {
    board: () => runBoard(),
    progress: () => runProgress({ dryRun: process.argv.includes('--dry-run') }),
  }
  const run = Object.hasOwn(commands, process.argv[2] ?? '') ? commands[process.argv[2]] : null
  if (!run) {
    console.error('Usage: human-todo-board.mjs board | progress [--dry-run]')
    process.exit(1)
  }
  run().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
