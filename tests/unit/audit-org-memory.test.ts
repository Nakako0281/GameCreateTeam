import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  RULE_LINE_BUDGET,
  STATE_MAX_BYTES,
  auditAlwaysOnRuleBudget,
  auditAutoIssueWorkflows,
  auditBrandAndRoleTerminology,
  auditPiiHoldoutAndPublicClaims,
  auditPostmortemClassification,
  auditPublishedToolSync,
  auditStateSize,
  runOrgMemoryAudit,
} from '../../scripts/audit-org-memory.mjs'

const REPO_ROOT = path.resolve('.')

describe('audit-org-memory deterministic vs time-sensitive separation (Issue #52 / L-13)', () => {
  it('passes cleanly on 2026-11-27 even with timeSensitive=true', () => {
    const res = runOrgMemoryAudit({
      root: REPO_ROOT,
      docsOnly: true,
      timeSensitive: true,
      forceTimeSensitivePricing: true,
      now: '2026-11-27T12:00:00Z',
    })
    expect(res.errors).toEqual([])
    // 公開直後のページを次の Search Console の記録に含める案内は、料金の鮮度とは別の警告
    expect(
      res.warnings
        .filter((w) => !w.startsWith('[GSC Warning]'))
        .every((w) => w.includes('gemini-4-argon'))
    ).toBe(true)
  })

  it('emits 7-day advance warning for gemini-4-argon on 2026-11-28 without failing', () => {
    const res = runOrgMemoryAudit({
      root: REPO_ROOT,
      docsOnly: true,
      timeSensitive: true,
      forceTimeSensitivePricing: true,
      now: '2026-11-28T00:00:00Z',
    })
    expect(res.errors).toEqual([])
    expect(
      res.warnings.some(
        (w) => w.includes('[Pricing Warning]') && w.includes('gemini-4-argon')
      )
    ).toBe(true)
  })

  it('does NOT block deterministic PR checks on 2026-12-01 (timeSensitive=false), while timeSensitive=true fails', () => {
    const deterministic = runOrgMemoryAudit({
      root: REPO_ROOT,
      docsOnly: true,
      timeSensitive: false,
      forceTimeSensitivePricing: true,
      now: '2026-12-01T00:00:00Z',
    })
    expect(deterministic.errors).toEqual([])
    expect(
      deterministic.warnings.some(
        (w) =>
          w.includes('[Pricing Warning]') &&
          w.includes('gemini-4-argon') &&
          w.includes('2026-11-30')
      )
    ).toBe(true)

    const timeSensitive = runOrgMemoryAudit({
      root: REPO_ROOT,
      docsOnly: true,
      timeSensitive: true,
      forceTimeSensitivePricing: true,
      now: '2026-12-01T00:00:00Z',
    })
    expect(
      timeSensitive.errors.some(
        (e) => e.includes('gemini-4-argon') && e.includes('2026-11-30')
      )
    ).toBe(true)
  })

  it('does NOT block deterministic PR checks on 2027-01-15 (>14 days stale), while timeSensitive=true fails on both staleness and expired deadlines', () => {
    const deterministic = runOrgMemoryAudit({
      root: REPO_ROOT,
      docsOnly: true,
      timeSensitive: false,
      forceTimeSensitivePricing: true,
      now: '2027-01-15T00:00:00Z',
    })
    expect(deterministic.errors).toEqual([])
    expect(
      deterministic.warnings.some((w) =>
        w.includes('PRICING_LAST_VERIFIED')
      )
    ).toBe(true)

    const timeSensitive = runOrgMemoryAudit({
      root: REPO_ROOT,
      docsOnly: true,
      timeSensitive: true,
      forceTimeSensitivePricing: true,
      now: '2027-01-15T00:00:00Z',
    })
    expect(
      timeSensitive.errors.some((e) => e.includes('PRICING_LAST_VERIFIED'))
    ).toBe(true)
    expect(
      timeSensitive.errors.some((e) => e.includes('gemini-4-argon'))
    ).toBe(true)
    expect(
      timeSensitive.errors.some((e) => e.includes('gemini-3-8-flash'))
    ).toBe(true)
  })

  it('suppresses pricing freshness alerts when llm-cost-calculator is temporarily planned (#88, #83)', () => {
    const suspendedRes = runOrgMemoryAudit({
      root: REPO_ROOT,
      docsOnly: true,
      timeSensitive: true,
      now: '2026-12-15T00:00:00Z',
    })
    expect(suspendedRes.errors).toEqual([])
    expect(
      suspendedRes.warnings.some((w) => w.includes('[Pricing Warning]'))
    ).toBe(false)
  })

  it('enforces always-on rule line budget as a non-blocking soft warning and keeps repo under budget', () => {
    expect(RULE_LINE_BUDGET).toBe(90)
    expect(auditAlwaysOnRuleBudget(REPO_ROOT)).toEqual([])

    const overBudget = auditAlwaysOnRuleBudget(REPO_ROOT, 10)
    // 常時読み込み3ファイル（AGENTS.md / CLAUDE.md / .claude/rules/OPERATIONS.md）が予算対象
    expect(overBudget).toHaveLength(3)
    for (const w of overBudget) expect(w).toContain('[RuleBudget Warning]')
    expect(overBudget.join('\n')).toContain('CLAUDE.md')
  })

  it('verifies 5-file published tool sync, terminology hygiene, and postmortem tier/evidence tags (L-17, L-18, #56)', () => {
    expect(auditPublishedToolSync(REPO_ROOT)).toEqual([])
    expect(auditBrandAndRoleTerminology(REPO_ROOT)).toEqual([])

    // L-26: Gemini/Antigravity 時代の旧エージェント名・旧設定パスの取り残しを検出する
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-agent-'))
    try {
      fs.mkdirSync(path.join(tmp, '.claude', 'skills', 'x'), { recursive: true })
      const skill = path.join(tmp, '.claude', 'skills', 'x', 'SKILL.md')
      fs.writeFileSync(skill, '- 企画時: `01_market_seo_strategist` を招集\n')
      expect(auditBrandAndRoleTerminology(tmp).join('\n')).toContain(
        '01_market_seo_strategist'
      )
      fs.writeFileSync(skill, '- 設定は `.agents/rules/AGENTS.md` を参照\n')
      expect(auditBrandAndRoleTerminology(tmp).join('\n')).toContain('.agents/')
      fs.writeFileSync(
        skill,
        '- 企画時: 01 `market-seo-strategist` を招集（`.claude/agents/`）\n'
      )
      expect(auditBrandAndRoleTerminology(tmp)).toEqual([])
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }

    const goodPostmortem =
      '| **L-99** | テスト失敗 | 原因 | `[Tier B: Harness/CLI]` `scripts/audit-org-memory.mjs` と `tests/unit/audit-org-memory.test.ts` に検査追加 |'
    expect(auditPostmortemClassification(goodPostmortem, 'test.md')).toEqual([])

    // 並行ブランチの採番衝突（L-31）
    const duplicated = auditPostmortemClassification(
      `${goodPostmortem}\n${goodPostmortem}`,
      'test.md'
    )
    expect(duplicated.length).toBeGreaterThan(0)
    expect(duplicated.every((e) => e.includes('more than one lesson'))).toBe(true)

    const missingTierAndPath =
      '| **L-99** | テスト失敗 | 原因 | 次回から気をつけます |'
    const badErrors = auditPostmortemClassification(
      missingTierAndPath,
      'test.md'
    )
    expect(badErrors).toHaveLength(2)
    expect(badErrors[0]).toContain('missing Resolution Tier tag')
    expect(badErrors[1]).toContain('missing concrete repository artifact path')
  })

  it('enforces author_association verification and found-by:ai-automation label on all workflows calling issues.create (Issue #75, #96)', () => {
    expect(auditAutoIssueWorkflows(REPO_ROOT)).toEqual([])

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-audit-'))
    const wfDir = path.join(tmpRoot, '.github', 'workflows')
    fs.mkdirSync(wfDir, { recursive: true })

    try {
      fs.writeFileSync(
        path.join(wfDir, 'bad-audit.yml'),
        `name: Bad\njobs:\n  run:\n    steps:\n      - run: |\n          await github.rest.issues.create({\n            title: 'fail',\n            labels: ['owner:ai', 'status:ready'],\n          })\n`
      )
      const errs1 = auditAutoIssueWorkflows(tmpRoot)
      expect(
        errs1.some((e) => e.includes('without verifying author_association'))
      ).toBe(true)
      expect(
        errs1.some((e) => e.includes("missing 'found-by:ai-automation' label"))
      ).toBe(true)

      fs.writeFileSync(
        path.join(wfDir, 'bad-audit.yml'),
        `name: Partial\njobs:\n  run:\n    steps:\n      - run: |\n          const a = i.author_association\n          await github.rest.issues.create({\n            title: 'ok',\n            labels: ['owner:ai', 'found-by:ai-automation'],\n          })\n          await github.rest.issues.create({\n            title: 'second-legacy',\n            labels: ['owner:ai', 'found-by:ai'],\n          })\n`
      )
      const errs2 = auditAutoIssueWorkflows(tmpRoot)
      expect(errs2).toHaveLength(1)
      expect(errs2[0]).toContain("call #2 missing 'found-by:ai-automation' label")
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })

  it('enforces blind PII holdout presence and blocks internal 98.9% benchmark claims in public pages/articles (Issue #95 / L-22)', () => {
    expect(auditPiiHoldoutAndPublicClaims(REPO_ROOT)).toEqual([])

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pii-claim-audit-'))
    const promoDir = path.join(tmpRoot, 'docs', 'promotions')
    fs.mkdirSync(promoDir, { recursive: true })
    try {
      fs.writeFileSync(
        path.join(promoDir, 'article.md'),
        '115件コーパス実測（全体 Recall 98.9% / Precision 100%）'
      )
      const errs = auditPiiHoldoutAndPublicClaims(tmpRoot)
      expect(
        errs.some((e) => e.includes('Missing independent blind holdout corpus'))
      ).toBe(true)
      expect(
        errs.some((e) => e.includes('Missing independent blind holdout test'))
      ).toBe(true)
      expect(
        errs.some((e) =>
          e.includes('cites internal PII benchmark score as a public quality claim')
        )
      ).toBe(true)
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })
})

describe('STATE.md size limit (L-42)', () => {
  it('keeps the real STATE.md under the limit', () => {
    expect(auditStateSize(REPO_ROOT)).toEqual([])
  })

  it('fails when daily logs pile up again', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'state-size-'))
    try {
      fs.mkdirSync(path.join(tmpRoot, 'docs'))
      const file = path.join(tmpRoot, 'docs/STATE.md')
      fs.writeFileSync(file, 'a'.repeat(STATE_MAX_BYTES))
      expect(auditStateSize(tmpRoot)).toEqual([])
      fs.writeFileSync(file, 'a'.repeat(STATE_MAX_BYTES + 1))
      expect(auditStateSize(tmpRoot)[0]).toContain('[StateSize]')
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })
})
