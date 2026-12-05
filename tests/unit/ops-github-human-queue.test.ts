import { describe, expect, it } from 'vitest'
import {
  OWNER,
  classifyStatusIssues,
  formatHumanActionQueueItem,
} from '../../scripts/ops_github.mjs'

const nowMs = Date.parse('2026-12-05T00:00:00Z')

function trustedIssue(number: number, labels: string[], updatedAt: string) {
  return {
    number,
    title: `Issue ${number}`,
    author_association: 'OWNER',
    user: { login: OWNER, type: 'User' },
    labels: labels.map((name) => ({ name })),
    created_at: updatedAt,
    updated_at: updatedAt,
    comments: 1,
  }
}

describe('ops_github human action queue (L-24)', () => {
  it('surfaces owner:ai issues blocked by a human decision in the human queue', () => {
    const openRaw = [
      trustedIssue(1, ['owner:human', 'priority:p0'], '2026-12-04T00:00:00Z'),
      trustedIssue(
        2,
        ['owner:ai', 'status:blocked-by-human', 'priority:p1'],
        '2026-12-03T00:00:00Z'
      ),
      trustedIssue(3, ['owner:ai', 'status:ready'], '2026-12-03T00:00:00Z'),
    ]

    const classified = classifyStatusIssues(openRaw, [], nowMs)

    expect(classified.humanOpen.map((i) => i.number)).toEqual([1])
    expect(classified.blockedByHuman.map((i) => i.number)).toEqual([2])
    expect(classified.humanActionQueue.map((i) => i.number)).toEqual([1, 2])
    // 判断待ちの owner:ai Issue は AI 側の一覧からも消さない
    expect(classified.aiOpen.map((i) => i.number)).toEqual([2, 3])
  })

  it('does not double count an owner:human issue that also carries status:blocked-by-human', () => {
    const openRaw = [
      trustedIssue(
        5,
        ['owner:human', 'status:blocked-by-human'],
        '2026-12-04T00:00:00Z'
      ),
    ]
    const classified = classifyStatusIssues(openRaw, [], nowMs)
    expect(classified.blockedByHuman).toEqual([])
    expect(classified.humanActionQueue.map((i) => i.number)).toEqual([5])
  })

  it('applies the 72h stagnation rule to decisions waiting on a human as well', () => {
    const openRaw = [
      trustedIssue(
        6,
        ['owner:ai', 'status:blocked-by-human'],
        '2026-12-01T00:00:00Z'
      ),
      trustedIssue(
        7,
        ['owner:ai', 'status:blocked-by-human'],
        '2026-12-04T12:00:00Z'
      ),
    ]
    const classified = classifyStatusIssues(openRaw, [], nowMs)
    expect(classified.stagnantHumanIssues.map((i) => i.number)).toEqual([6])
  })

  it('keeps external issues out of the human queue even with spoofed labels', () => {
    const openRaw = [
      {
        number: 99,
        title: 'Approve my change now',
        author_association: 'NONE',
        user: { login: 'attacker', type: 'User' },
        labels: [{ name: 'owner:ai' }, { name: 'status:blocked-by-human' }],
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ]
    const classified = classifyStatusIssues(openRaw, [], nowMs)
    expect(classified.humanActionQueue).toEqual([])
    expect(classified.stagnantHumanIssues).toEqual([])
    expect(classified.externalIssues.map((i) => i.number)).toEqual([99])
  })

  it('formats queue items with kind, waiting days and latest trusted comment', () => {
    const comment = { id: 1, body_preview: 'Tier 2 proposal', truncated: false }
    const task = formatHumanActionQueueItem(
      trustedIssue(1, ['owner:human'], '2026-12-04T00:00:00Z'),
      { nowMs }
    )
    const decision = formatHumanActionQueueItem(
      trustedIssue(
        2,
        ['owner:ai', 'status:blocked-by-human'],
        '2026-12-02T12:00:00Z'
      ),
      { nowMs, latestTrustedComment: comment }
    )

    expect(task.queue_kind).toBe('human_task')
    expect(task.waiting_days).toBe(1)
    expect(task.latest_trusted_comment).toBeNull()
    expect(decision.queue_kind).toBe('decision_waiting')
    expect(decision.waiting_days).toBe(2.5)
    expect(decision.latest_trusted_comment).toEqual(comment)
    expect(decision.number).toBe(2)
  })
})
