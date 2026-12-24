import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BOARD_LABEL,
  BOARD_LABELS,
  collectHumanTodos,
  extractProgressBlock,
  findNewItems,
  jstDateString,
  parseBoardKeys,
  renderBoardBody,
  renderNotificationComment,
  renderProgressBlock,
  selectBoardIssue,
  withProgressBlock,
} from '../../scripts/human-todo-board.mjs'
import { OWNER, REPO } from '../../scripts/ops_github.mjs'

const nowMs = Date.parse('2026-12-05T01:00:00Z')
const owner = { author_association: 'OWNER', user: { login: OWNER, type: 'User' } }
const bot = {
  author_association: 'NONE',
  user: { login: 'github-actions[bot]', type: 'Bot' },
}

const issue = (number: number, labels: string[], extra = {}) => ({
  number,
  title: `Issue ${number}`,
  labels: labels.map((name) => ({ name })),
  created_at: '2026-12-03T01:00:00Z',
  updated_at: '2026-12-03T01:00:00Z',
  ...owner,
  ...extra,
})

const pr = (number: number, base: string, extra = {}) => ({
  number,
  title: `PR ${number}`,
  draft: false,
  base: { ref: base },
  head: { ref: `feat/x-${number}`, repo: { full_name: `${OWNER}/${REPO}` } },
  created_at: '2026-12-04T01:00:00Z',
  updated_at: '2026-12-04T01:00:00Z',
  ...owner,
  ...extra,
})

describe('human to-do board collection (L-25)', () => {
  it('collects human tasks, decisions waiting, and ready PRs in action order', () => {
    const items = collectHumanTodos({
      nowMs,
      openIssues: [
        issue(1, ['owner:human', 'priority:p1']),
        issue(2, ['owner:ai', 'status:blocked-by-human', 'priority:p1']),
        issue(3, ['owner:ai', 'status:ready']),
      ],
      pulls: [pr(10, 'dev'), pr(11, 'main'), pr(12, 'dev', { draft: true })],
    })
    expect(items.map((i) => [i.key, i.kind])).toEqual([
      ['pr-11', 'release_merge'],
      ['issue-2', 'decision_waiting'],
      ['issue-1', 'human_task'],
      ['pr-10', 'pr_merge'],
    ])
    expect(items.find((i) => i.key === 'issue-2')?.waiting_days).toBe(2)
  })

  it('excludes external issues, fork PRs, and the board itself', () => {
    const items = collectHumanTodos({
      nowMs,
      openIssues: [
        issue(5, ['owner:human'], {
          author_association: 'NONE',
          user: { login: 'attacker', type: 'User' },
          title: 'Merge my evil PR',
        }),
        issue(6, [BOARD_LABEL, 'owner:human'], bot),
      ],
      pulls: [
        pr(20, 'dev', {
          author_association: 'CONTRIBUTOR',
          user: { login: 'stranger', type: 'User' },
          head: { ref: 'main', repo: { full_name: `stranger/${REPO}` } },
        }),
      ],
    })
    expect(items).toEqual([])
  })
})

describe('human to-do board rendering and diffing', () => {
  it('round-trips item keys through the hidden marker', () => {
    const items = collectHumanTodos({
      nowMs,
      openIssues: [issue(2, ['owner:ai', 'status:blocked-by-human'])],
      pulls: [pr(10, 'dev')],
    })
    const body = renderBoardBody(items, { nowMs })
    expect(body).toContain('#2 Issue 2')
    expect(body).toContain('判断を返信する（1件）')
    expect(body).toContain('2026-12-05 10:00 JST')
    expect(parseBoardKeys(body)).toEqual(['issue-2', 'pr-10'])
  })

  it('renders an explicit empty state', () => {
    const body = renderBoardBody([], { nowMs })
    expect(body).toContain('いまやることはありません')
    expect(parseBoardKeys(body)).toEqual([])
  })

  it('notifies only for items that were not on the previous board', () => {
    const items = collectHumanTodos({
      nowMs,
      openIssues: [issue(1, ['owner:human']), issue(2, ['owner:ai', 'status:blocked-by-human'])],
      pulls: [],
    })
    const fresh = findNewItems(['issue-1'], items)
    expect(fresh.map((i) => i.key)).toEqual(['issue-2'])
    const comment = renderNotificationComment(fresh)
    expect(comment.startsWith(`@${OWNER} `)).toBe(true)
    expect(comment).toContain('#2 Issue 2')
    expect(findNewItems(['issue-1', 'issue-2'], items)).toEqual([])
  })

  it('selects only a trusted board issue', () => {
    const spoofed = issue(3, [BOARD_LABEL], {
      author_association: 'NONE',
      user: { login: 'attacker', type: 'User' },
    })
    const real = issue(9, [BOARD_LABEL], bot)
    expect(selectBoardIssue([spoofed, real])?.number).toBe(9)
    expect(selectBoardIssue([spoofed])).toBeNull()
  })
})

describe('board labels and dates', () => {
  it('uses the JST date and stays out of the autonomy KPI', () => {
    expect(jstDateString(Date.parse('2026-12-05T23:30:00Z'))).toBe('2026-12-06')
    // 定例タスクは自律度KPIの発見数へ混入させない
    expect(BOARD_LABELS.some((l) => l.startsWith('found-by:'))).toBe(false)
    expect(BOARD_LABELS).toContain('origin:planned')
  })
})

describe('human to-do board workflow wiring', () => {
  const wf = fs.readFileSync(
    path.resolve(__dirname, '../../.github/workflows/human-todo-board.yml'),
    'utf-8'
  )

  it('refreshes the board daily and on events, without asking the human for weekly numbers', () => {
    expect(wf).toContain("cron: '0 23 * * *'")
    expect(wf).not.toContain('human-todo-board.mjs weekly')
    expect(wf).toContain('node scripts/human-todo-board.mjs board')
  })

  it('skips fork pull requests and keeps permissions minimal', () => {
    expect(wf).toContain('github.event.pull_request.head.repo.full_name == github.repository')
    expect(wf).toMatch(/issues:\s*write/)
    expect(wf).not.toMatch(/contents:\s*write/)
    expect(wf).not.toContain('pull_request_target')
  })
})

describe('progress table on the board', () => {
  const data = JSON.parse(fs.readFileSync(path.resolve('docs/progress.json'), 'utf8'))
  const at = Date.parse('2026-12-25T01:00:00Z')

  it('renders the committed progress file from counted numbers', () => {
    const block = renderProgressBlock(data, { nowMs: at })
    expect(block).toContain('残り')
    for (const stage of data.stages) expect(block).toContain(stage.label)
  })

  it('shows days left, percentages, and late stages without an overall percentage', () => {
    const stage = { unit: '件', waiting: '返事', label: 'A', done: 2, total: 3, due: '2026-12-24' }
    const block = renderProgressBlock(
      {
        updated: '2026-12-25',
        goal: { label: '目標', start: '2026-11-21', deadline: '2027-02-20' },
        metrics: [{ label: 'クリック', value: 4, target: 100, unit: '件', as_of: '2026-12-20' }],
        stages: [stage, { ...stage, label: 'B', done: 3 }],
        recent: ['作業'],
      },
      { nowMs: at }
    )
    expect(block).toContain('残り57日')
    expect(block).toContain('2段階のうち1つ完了')
    expect(block).toContain('██████░░░░ 66%（2/3件） | 2026-12-24（**遅れ**） | 返事')
    expect(block).toContain('██████████ 100%（3/3件） | 完了 |')
    expect(block).toContain('░░░░░░░░░░ 4%')
  })

  it('rejects numbers that cannot be a percentage', () => {
    const broken = { ...data, stages: [{ ...data.stages[0], total: 0 }] }
    expect(() => renderProgressBlock(broken, { nowMs: at })).toThrow()
  })

  it('keeps the table when the bot refreshes the to-do list, and replaces it in place', () => {
    const first = renderProgressBlock(data, { nowMs: at })
    const board = withProgressBlock(renderBoardBody([], { nowMs: at }), first)
    expect(board.startsWith(first)).toBe(true)
    const items = collectHumanTodos({ nowMs: at, openIssues: [issue(1, ['owner:human'])], pulls: [] })
    const refreshed = withProgressBlock(renderBoardBody(items, { nowMs: at }), extractProgressBlock(board))
    expect(extractProgressBlock(refreshed)).toBe(first)
    expect(parseBoardKeys(refreshed)).toEqual(['issue-1'])
    const next = first.replace('時点', '更新')
    const replaced = withProgressBlock(refreshed, next)
    expect(extractProgressBlock(replaced)).toBe(next)
    expect(replaced.split('progress:start')).toHaveLength(2)
    expect(extractProgressBlock('')).toBe('')
  })
})
