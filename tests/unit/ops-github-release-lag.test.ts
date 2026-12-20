import { describe, expect, it } from 'vitest'
import {
  RELEASE_LAG_THRESHOLD_DAYS,
  evaluateReleaseLag,
} from '../../scripts/ops_github.mjs'

const NOW = Date.parse('2026-12-20T01:00:00Z')
const commitAt = (iso: string) => ({ commit: { committer: { date: iso } } })

describe('ops_github release lag (L-36)', () => {
  it('uses a weekly threshold that matches the Saturday release cadence', () => {
    expect(RELEASE_LAG_THRESHOLD_DAYS).toBe(7)
  })

  it('reports nothing to release when dev has no commits beyond main', () => {
    const r = evaluateReleaseLag({ ahead_by: 0, commits: [] }, { nowMs: NOW })
    expect(r.status).toBe('released')
    expect(r.needs_release).toBe(false)
    expect(r.warning).toBeNull()
  })

  it('stays quiet while the oldest unreleased change is younger than a week', () => {
    const r = evaluateReleaseLag(
      { ahead_by: 2, commits: [commitAt('2026-12-17T00:00:00Z'), commitAt('2026-12-19T00:00:00Z')] },
      { nowMs: NOW }
    )
    expect(r.status).toBe('pending')
    expect(r.lag_days).toBe(3)
    expect(r.needs_release).toBe(false)
  })

  it('flags an overdue release from the oldest unreleased commit, not the newest', () => {
    // 2026-12-20 の実例: 本番は 12/12 のまま、dev に 12/13 以降の31コミットが溜まっていた
    const r = evaluateReleaseLag(
      {
        ahead_by: 31,
        commits: [commitAt('2026-12-19T23:00:00Z'), commitAt('2026-12-13T01:00:00Z')],
      },
      { nowMs: NOW }
    )
    expect(r.status).toBe('overdue')
    expect(r.unreleased_commits).toBe(31)
    expect(r.oldest_unreleased_at).toBe('2026-12-13T01:00:00.000Z')
    expect(r.lag_days).toBe(7)
    expect(r.needs_release).toBe(true)
    expect(r.warning).toContain('L-36')
  })

  it('returns unknown instead of guessing when the compare data is missing or undated', () => {
    expect(evaluateReleaseLag(null, { nowMs: NOW }).status).toBe('unknown')
    const undated = evaluateReleaseLag({ ahead_by: 3, commits: [{}] }, { nowMs: NOW })
    expect(undated.status).toBe('unknown')
    expect(undated.lag_days).toBeNull()
    expect(undated.needs_release).toBe(false)
  })
})
