import { describe, expect, it } from 'vitest'
import { validateHumanIssueComment } from '../../scripts/ops_github.mjs'

const humanIssue = { state: 'open', labels: [{ name: 'owner:human' }] }

describe('ops_github comment-issue on human requests (L-41)', () => {
  it('blocks a comment that leaves the old title and steps in place', () => {
    // 2026-12-27 の実例: #163 に「記事 #2 は公開済み」とコメントしただけで、題名は「記事 #2 の投稿」のままだった
    const r = validateHumanIssueComment(humanIssue, {})
    expect(r.valid).toBe(false)
    expect(r.reason).toContain('--new-title')
  })

  it('requires both the title and the body, because the to-do board shows only the title', () => {
    expect(validateHumanIssueComment(humanIssue, { 'new-title': 'x' }).valid).toBe(false)
    expect(validateHumanIssueComment(humanIssue, { 'new-body': 'x' }).valid).toBe(false)
    expect(validateHumanIssueComment(humanIssue, { 'new-title': true, 'new-body': true }).valid).toBe(false)
  })

  it('returns the rewrite to apply when both are given', () => {
    const r = validateHumanIssueComment(humanIssue, { 'new-title': 'T', 'new-body': 'B' })
    expect(r).toEqual({ valid: true, update: { title: 'T', body: 'B' } })
  })

  it('allows an explicit statement that the request did not change, but not together with a rewrite', () => {
    expect(validateHumanIssueComment(humanIssue, { 'request-unchanged': true }).valid).toBe(true)
    expect(
      validateHumanIssueComment(humanIssue, { 'request-unchanged': true, 'new-title': 'T', 'new-body': 'B' }).valid
    ).toBe(false)
  })

  it('does not affect AI issues or closed human issues', () => {
    expect(validateHumanIssueComment({ state: 'open', labels: ['owner:ai'] }, {}).valid).toBe(true)
    expect(validateHumanIssueComment({ state: 'closed', labels: ['owner:human'] }, {}).valid).toBe(true)
  })
})
