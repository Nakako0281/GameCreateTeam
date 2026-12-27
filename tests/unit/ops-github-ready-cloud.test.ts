import { describe, expect, it, vi } from 'vitest'
import { markPullRequestReady } from '../../scripts/ops_github.mjs'

const pr = { number: 172, node_id: 'PR_x' }

describe('ops_github ready promotion in cloud sessions', () => {
  it('uses GraphQL when it is available', async () => {
    const rest = vi.fn()
    const graphql = vi.fn().mockResolvedValue({
      markPullRequestReadyForReview: { pullRequest: { isDraft: false } },
    })
    expect(await markPullRequestReady(pr, { graphql, rest })).toBe(false)
    expect(rest).not.toHaveBeenCalled()
  })

  it('switches to the REST route that the cloud error message names', async () => {
    const graphql = vi.fn().mockRejectedValue(
      new Error('GitHub GraphQL is not available ... POST /repos/{owner}/{repo}/pulls/{n}/ccr/ready_for_review')
    )
    const rest = vi.fn().mockResolvedValue({ draft: false })
    expect(await markPullRequestReady(pr, { graphql, rest })).toBe(false)
    expect(rest).toHaveBeenCalledWith('/pulls/172/ccr/ready_for_review', 'POST')
  })

  it('does not hide other failures, and does not claim success without a clear answer', async () => {
    const rest = vi.fn().mockResolvedValue({})
    await expect(
      markPullRequestReady(pr, { graphql: vi.fn().mockRejectedValue(new Error('401 Bad credentials')), rest })
    ).rejects.toThrow('401')
    expect(rest).not.toHaveBeenCalled()
    const graphql = vi.fn().mockRejectedValue(new Error('/ccr/ready_for_review'))
    expect(await markPullRequestReady(pr, { graphql, rest })).toBe(true)
  })
})
