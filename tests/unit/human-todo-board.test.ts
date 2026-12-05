import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BOARD_LABEL,
  BOARD_LABELS,
  WEEKLY_LABELS,
  collectHumanTodos,
  findNewItems,
  jstDateString,
  parseBoardKeys,
  renderBoardBody,
  renderNotificationComment,
  renderWeeklyBody,
  selectBoardIssue,
  weeklyTitle,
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

describe('weekly data sharing issue (#102: Saturdays, 3 minutes)', () => {
  it('uses the JST date and a planned, human-owned label set', () => {
    expect(jstDateString(Date.parse('2026-12-05T23:30:00Z'))).toBe('2026-12-06')
    expect(weeklyTitle(Date.parse('2026-12-05T00:00:00Z'))).toBe(
      '[Human] 週次データ共有 2026-12-05（土曜・3分）'
    )
    expect(WEEKLY_LABELS).toEqual(expect.arrayContaining(['owner:human', 'origin:planned']))
    // 定例タスクは自律度KPIの発見数へ混入させない
    expect([...WEEKLY_LABELS, ...BOARD_LABELS].some((l) => l.startsWith('found-by:'))).toBe(false)
    expect(BOARD_LABELS).toContain('origin:planned')
  })

  it('includes the copy-paste template', () => {
    const body = renderWeeklyBody()
    for (const field of ['表示回数:', 'クリック数:', '平均CTR:', '平均掲載順位:', '登録済みページ数:']) {
      expect(body).toContain(field)
    }
  })
})

describe('human to-do board workflow wiring', () => {
  const wf = fs.readFileSync(
    path.resolve(__dirname, '../../.github/workflows/human-todo-board.yml'),
    'utf-8'
  )

  it('runs the weekly job on Saturday 09:00 JST and refreshes the board daily and on events', () => {
    expect(wf).toContain("cron: '0 0 * * 6'")
    expect(wf).toContain("github.event.schedule == '0 0 * * 6'")
    expect(wf).toContain('node scripts/human-todo-board.mjs weekly')
    expect(wf).toContain('node scripts/human-todo-board.mjs board')
  })

  it('skips fork pull requests and keeps permissions minimal', () => {
    expect(wf).toContain('github.event.pull_request.head.repo.full_name == github.repository')
    expect(wf).toMatch(/issues:\s*write/)
    expect(wf).not.toMatch(/contents:\s*write/)
    expect(wf).not.toContain('pull_request_target')
  })
})
