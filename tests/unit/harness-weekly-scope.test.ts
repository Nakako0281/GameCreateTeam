import { describe, expect, it } from 'vitest'
import {
  evaluatePreToolGuard,
  isDailyWorkFile,
  isWeeklyRetroTranscript,
} from '../../scripts/hooks/pre-tool-guard.mjs'

const user = (content: unknown) => JSON.stringify({ type: 'user', message: { role: 'user', content } })
const WEEKLY = '[SCHEDULED TASK]\n<scheduled-task name="autogrowth-weekly-retro" file="x">'

const guard = (payload: object, weekly: boolean, changed: string[] = []) =>
  evaluatePreToolGuard(payload, {
    repoRoot: '/repo',
    currentBranch: 'ops/weekly',
    isWeeklySession: () => weekly,
    listChangedFiles: () => changed,
  }).decision

const bash = (command: string) => ({ tool_name: 'Bash', tool_input: { command }, cwd: '/repo' })
const edit = (file_path: string) => ({ tool_name: 'Edit', tool_input: { file_path }, cwd: '/repo' })

describe('weekly retro scope guard (L-43)', () => {
  it('recognises a weekly session only by its first request', () => {
    expect(isWeeklyRetroTranscript(['{"type":"queue-operation"}', user(WEEKLY)].join('\n'))).toBe(true)
    expect(isWeeklyRetroTranscript(user([{ type: 'text', text: WEEKLY }]))).toBe(true)
    expect(isWeeklyRetroTranscript(user('<command-name>/audit-and-evolve</command-name>'))).toBe(true)
    // 日次や通常のチャットで、途中に週次の話が出ても対象にしない
    expect(isWeeklyRetroTranscript([user('ページを作って'), user(WEEKLY)].join('\n'))).toBe(false)
    expect(isWeeklyRetroTranscript(user('<scheduled-task name="autogrowth-daily-ops">'))).toBe(false)
    expect(isWeeklyRetroTranscript('')).toBe(false)
  })

  it('makes site changes impossible to edit, commit, push or propose in a weekly session', () => {
    // 2026-12-28 の実例: 週次のセッションで写真の測定とサイトの表の変更まで進めた
    const site = ['src/pages/tools/pdf-organizer.astro']
    expect(guard(edit('/repo/src/pages/new.astro'), true)).toBe('deny')
    expect(guard(bash('git add -A && git commit -m x'), true, site)).toBe('deny')
    expect(guard(bash('git push -u origin ops/weekly'), true, site)).toBe('deny')
    expect(guard(bash('node scripts/ops_github.mjs create-pr ops/weekly "t" b.md dev'), true, site)).toBe('deny')
  })

  it('makes desktop control unavailable in a weekly session only', () => {
    const access = { tool_name: 'mcp__computer-use__request_access', tool_input: { apps: ['ペイント'] } }
    expect(guard(access, true)).toBe('deny')
    expect(guard(access, false)).toBe('allow')
  })

  it('lets the weekly session record results and improve how the work is done', () => {
    const records = ['docs/METRICS_LOG.md', 'scripts/ops_github.mjs', 'tests/unit/a.test.ts']
    expect(guard(edit('/repo/docs/METRICS_LOG.md'), true)).toBe('allow')
    expect(guard(bash('git commit -m x'), true, records)).toBe('allow')
    expect(guard(bash('npm run test'), true, ['src/a.ts'])).toBe('allow')
  })

  it('does not affect other sessions, and never weakens an existing deny', () => {
    expect(guard(edit('/repo/src/pages/new.astro'), false)).toBe('allow')
    expect(guard(bash('git commit -m x'), false, ['src/a.ts'])).toBe('allow')
    expect(guard(bash('gh pr merge 1'), true, ['src/a.ts'])).toBe('deny')
  })

  it('covers the site, measurements and article drafts, but not the topic list', () => {
    expect(isDailyWorkFile('src\\pages\\a.astro')).toBe(true)
    expect(isDailyWorkFile('public/robots.txt')).toBe(true)
    expect(isDailyWorkFile('docs/experiments/photo-editing/README.md')).toBe(true)
    expect(isDailyWorkFile('docs/promotions/10-draft-a.md')).toBe(true)
    expect(isDailyWorkFile('docs/promotions/README.md')).toBe(false)
    expect(isDailyWorkFile('docs/src/a.md')).toBe(false)
    expect(isDailyWorkFile('scripts/a.mjs')).toBe(false)
  })
})
