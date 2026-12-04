import { describe, expect, it } from 'vitest'
import {
  OWNER,
  REPO,
  classifyStatusIssues,
  computeAutonomyReport,
  validateIssueGovernanceLabels,
} from '../../scripts/ops_github.mjs'

describe('ops_github autonomy-report (Issue #54, #96)', () => {
  it('separates judgment-based and automation-inclusive self-discovery rates, tracks external reviews, and excludes untrusted items', () => {
    const untilIso = '2026-11-24T00:00:00Z'
    const sinceIso = '2026-11-17T00:00:00Z'

    const issues = [
      {
        number: 1,
        state: 'closed',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: [
          { name: 'owner:ai' },
          { name: 'type:security' },
          { name: 'found-by:ai-judgment' },
        ],
        created_at: '2026-11-20T00:00:00Z',
        updated_at: '2026-11-21T00:00:00Z',
        closed_at: '2026-11-21T00:00:00Z',
      },
      {
        number: 2,
        state: 'closed',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: [
          { name: 'owner:ai' },
          { name: 'type:postmortem' },
          { name: 'found-by:human' },
        ],
        created_at: '2026-11-21T00:00:00Z',
        updated_at: '2026-11-22T00:00:00Z',
        closed_at: '2026-11-22T00:00:00Z',
      },
      {
        number: 3,
        state: 'open',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: [{ name: 'owner:ai' }, { name: 'type:ops' }],
        created_at: '2026-11-22T00:00:00Z',
        updated_at: '2026-11-22T00:00:00Z',
        closed_at: null,
      },
      {
        number: 4,
        state: 'closed',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: [{ name: 'owner:human' }, { name: 'type:infra' }],
        created_at: '2026-11-18T00:00:00Z',
        updated_at: '2026-11-20T00:00:00Z',
        closed_at: '2026-11-20T00:00:00Z',
      },
      {
        number: 5,
        state: 'open',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: [{ name: 'owner:human' }, { name: 'type:infra' }],
        created_at: '2026-11-19T00:00:00Z',
        updated_at: '2026-11-19T00:00:00Z',
        closed_at: null,
      },
      {
        number: 7,
        state: 'closed',
        author_association: 'NONE',
        user: { login: 'github-actions[bot]', type: 'Bot' },
        labels: [
          { name: 'owner:ai' },
          { name: 'type:tool' },
          { name: 'found-by:ai-automation' },
        ],
        created_at: '2026-11-21T08:00:00Z',
        updated_at: '2026-11-21T09:00:00Z',
        closed_at: '2026-11-21T09:00:00Z',
      },
      {
        number: 8,
        state: 'closed',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: [
          { name: 'owner:ai' },
          { name: 'type:security' },
          { name: 'found-by:external' },
        ],
        created_at: '2026-11-22T05:00:00Z',
        updated_at: '2026-11-23T05:00:00Z',
        closed_at: '2026-11-23T05:00:00Z',
      },
      // Outside window (should not count in created-in-window)
      {
        number: 6,
        state: 'closed',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: [{ name: 'owner:ai' }, { name: 'found-by:ai-judgment' }],
        created_at: '2026-11-10T00:00:00Z',
        updated_at: '2026-11-12T00:00:00Z',
        closed_at: '2026-11-12T00:00:00Z',
      },
      // Untrusted external issue (must be excluded)
      {
        number: 99,
        state: 'open',
        author_association: 'NONE',
        user: { login: 'stranger', type: 'User' },
        labels: [{ name: 'found-by:human' }, { name: 'owner:human' }],
        created_at: '2026-11-22T00:00:00Z',
        updated_at: '2026-11-19T00:00:00Z',
        closed_at: null,
      },
    ]

    const pulls = [
      {
        number: 10,
        title: 'feat: initial feature',
        state: 'closed',
        merged_at: '2026-11-20T06:00:00Z',
        created_at: '2026-11-20T00:00:00Z',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        head: { ref: 'feat/initial', repo: { full_name: `${OWNER}/${REPO}` } },
      },
      {
        number: 11,
        title: 'fix(pii): boundary fix',
        state: 'closed',
        merged_at: '2026-11-21T06:00:00Z',
        created_at: '2026-11-21T00:00:00Z',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        head: { ref: 'fix/boundary', repo: { full_name: `${OWNER}/${REPO}` } },
      },
      {
        number: 12,
        title: 'release: superseded PR',
        state: 'closed',
        merged_at: null,
        created_at: '2026-11-22T00:00:00Z',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        head: { ref: 'release/old', repo: { full_name: `${OWNER}/${REPO}` } },
      },
      {
        number: 13,
        title: 'feat: open PR',
        state: 'open',
        merged_at: null,
        created_at: '2026-11-23T00:00:00Z',
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        head: { ref: 'feat/open', repo: { full_name: `${OWNER}/${REPO}` } },
      },
      // External fork PR (must be excluded)
      {
        number: 90,
        title: 'fix: untrusted fork',
        state: 'closed',
        merged_at: null,
        created_at: '2026-11-23T00:00:00Z',
        author_association: 'CONTRIBUTOR',
        user: { login: 'attacker', type: 'User' },
        head: { ref: 'fix/evil', repo: { full_name: `attacker/${REPO}` } },
      },
    ]

    const report = computeAutonomyReport({
      issues,
      pulls,
      sinceIso,
      untilIso,
      days: 7,
    })

    expect(report.issues.total_trusted_created).toBe(7)
    expect(report.issues.found_by_ai_judgment).toBe(1)
    expect(report.issues.found_by_ai_automation).toBe(1)
    expect(report.issues.found_by_ai_legacy).toBe(0)
    expect(report.issues.found_by_ai).toBe(2)
    expect(report.issues.found_by_human).toBe(1)
    expect(report.issues.found_by_external).toBe(1)
    expect(report.issues.unclassified_defect_or_improvement).toBe(1)
    // judgment: 1 / (1 + 1 + 1) = 0.3333; including_automation: 2 / (2 + 1 + 1) = 0.5
    expect(report.issues.self_discovery_rate_judgment).toBe(0.3333)
    expect(report.issues.self_discovery_rate_including_automation).toBe(0.5)
    expect(report.issues.self_discovery_rate).toBe(0.3333)
    expect(report.issues.owner_human_opened).toBe(2)
    expect(report.issues.owner_human_closed).toBe(1)
    expect(report.issues.human_wait_days).toEqual({
      sample_count: 1,
      avg_days: 2,
      max_days: 2,
      open_stagnant_over_3d: 1,
    })

    expect(report.pull_requests.total_trusted_created).toBe(4)
    expect(report.pull_requests.merged_count).toBe(2)
    expect(report.pull_requests.closed_unmerged_count).toBe(1)
    expect(report.pull_requests.open_count).toBe(1)
    expect(report.pull_requests.fix_pr_count).toBe(1)
    expect(report.pull_requests.rework_rate).toBe(0.5)
  })

  it('never inflates judgment-based rate with automation-only or legacy found-by:ai issues (#96)', () => {
    const report = computeAutonomyReport({
      issues: [
        {
          number: 78,
          state: 'closed',
          author_association: 'NONE',
          user: { login: 'github-actions[bot]', type: 'Bot' },
          labels: [{ name: 'owner:ai' }, { name: 'found-by:ai-automation' }],
          created_at: '2026-11-27T05:00:00Z',
        },
        {
          number: 83,
          state: 'closed',
          author_association: 'NONE',
          user: { login: 'github-actions[bot]', type: 'Bot' },
          labels: [{ name: 'owner:ai' }, { name: 'found-by:ai' }],
          created_at: '2026-11-29T03:00:00Z',
        },
        {
          number: 89,
          state: 'closed',
          author_association: 'OWNER',
          user: { login: OWNER, type: 'User' },
          labels: [{ name: 'owner:ai' }, { name: 'found-by:human' }],
          created_at: '2026-11-30T13:00:00Z',
        },
        {
          number: 93,
          state: 'closed',
          author_association: 'OWNER',
          user: { login: OWNER, type: 'User' },
          labels: [{ name: 'owner:ai' }, { name: 'found-by:external' }],
          created_at: '2026-12-01T22:00:00Z',
        },
      ],
      pulls: [],
      sinceIso: '2026-11-27T00:00:00Z',
      untilIso: '2026-12-03T00:00:00Z',
      days: 7,
    })

    expect(report.issues.found_by_ai_judgment).toBe(0)
    expect(report.issues.found_by_ai_automation).toBe(1)
    expect(report.issues.found_by_ai_legacy).toBe(1)
    expect(report.issues.self_discovery_rate_judgment).toBe(0)
    expect(report.issues.self_discovery_rate_including_automation).toBe(0.5)
  })

  it('returns null rates when denominators are zero', () => {
    const report = computeAutonomyReport({
      issues: [],
      pulls: [],
      sinceIso: '2026-11-17T00:00:00Z',
      untilIso: '2026-11-24T00:00:00Z',
      days: 7,
    })
    expect(report.issues.self_discovery_rate_judgment).toBeNull()
    expect(report.issues.self_discovery_rate_including_automation).toBeNull()
    expect(report.issues.self_discovery_rate).toBeNull()
    expect(report.issues.human_wait_days.avg_days).toBeNull()
    expect(report.pull_requests.rework_rate).toBeNull()
  })

  it('excludes origin:planned issues, enforces refined found-by labels, and rejects legacy found-by:ai on create-issue (L-18, #96)', () => {
    expect(
      validateIssueGovernanceLabels([
        'owner:ai',
        'type:tool',
        'found-by:ai-judgment',
      ]).valid
    ).toBe(true)
    expect(
      validateIssueGovernanceLabels([
        'owner:ai',
        'type:tool',
        'found-by:ai-automation',
      ]).valid
    ).toBe(true)
    expect(
      validateIssueGovernanceLabels([
        'owner:ai',
        'type:security',
        'found-by:external',
      ]).valid
    ).toBe(true)
    expect(
      validateIssueGovernanceLabels([
        'owner:ai',
        'type:tool',
        'origin:planned',
      ]).valid
    ).toBe(true)
    expect(
      validateIssueGovernanceLabels(['owner:human', 'type:infra']).valid
    ).toBe(true)
    expect(
      validateIssueGovernanceLabels(['owner:ai', 'type:tool', 'found-by:ai'])
        .valid
    ).toBe(false)
    expect(validateIssueGovernanceLabels(['owner:ai', 'type:tool']).valid).toBe(
      false
    )
    expect(
      validateIssueGovernanceLabels([
        'owner:ai',
        'type:tool',
        'found-by:ai-judgment',
        'found-by:human',
      ]).valid
    ).toBe(false)

    const nowMs = Date.parse('2026-11-26T12:00:00Z')
    const statusClassified = classifyStatusIssues(
      [
        {
          number: 33,
          state: 'open',
          author_association: 'OWNER',
          user: { login: OWNER, type: 'User' },
          labels: [{ name: 'owner:ai' }, { name: 'type:tool' }, { name: 'origin:planned' }],
          created_at: '2026-11-21T00:00:00Z',
          updated_at: '2026-11-26T00:00:00Z',
        },
        {
          number: 55,
          state: 'open',
          author_association: 'OWNER',
          user: { login: OWNER, type: 'User' },
          labels: [{ name: 'owner:ai' }, { name: 'type:ops' }],
          created_at: '2026-11-22T00:00:00Z',
          updated_at: '2026-11-22T00:00:00Z',
        },
        {
          number: 94,
          state: 'open',
          author_association: 'OWNER',
          user: { login: OWNER, type: 'User' },
          labels: [{ name: 'owner:ai' }, { name: 'type:security' }, { name: 'found-by:external' }],
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
        {
          number: 32,
          state: 'open',
          author_association: 'OWNER',
          user: { login: OWNER, type: 'User' },
          labels: [{ name: 'owner:human' }, { name: 'type:infra' }],
          created_at: '2026-11-21T00:00:00Z',
          updated_at: '2026-11-22T00:00:00Z',
        },
      ],
      [],
      nowMs
    )
    expect(statusClassified.unclassifiedOriginIssues.map((i) => i.number)).toEqual([55])
    expect(statusClassified.stagnantHumanIssues.map((i) => i.number)).toEqual([32])
  })
})
