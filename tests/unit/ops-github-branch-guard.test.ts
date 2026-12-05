import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  evaluateBranchSync,
  validateCreatePrBranchGuard,
} from '../../scripts/ops_github.mjs'

describe('ops_github branch sync & create-pr governance guard (Layer 2)', () => {
  it('classifies branch sync states and fails closed when compare data is missing', () => {
    expect(
      evaluateBranchSync({ status: 'behind', ahead_by: 0, behind_by: 12 })
    ).toEqual({
      status: 'behind',
      main_ahead_by: 0,
      dev_ahead_by: 12,
      needs_escalation: false,
      warning: null,
    })

    const diverged = evaluateBranchSync({
      status: 'diverged',
      ahead_by: 2,
      behind_by: 24,
    })
    expect(diverged.needs_escalation).toBe(true)
    expect(diverged.main_ahead_by).toBe(2)
    expect(diverged.dev_ahead_by).toBe(24)
    expect(diverged.warning).toContain('ahead of origin/dev by 2 commit(s)')

    const unknown = evaluateBranchSync(null)
    expect(unknown.needs_escalation).toBe(true)
    expect(unknown.status).toBe('unknown')

    const mergeCommitOnly = evaluateBranchSync({
      status: 'ahead',
      ahead_by: 1,
      behind_by: 0,
      files: [],
    })
    // 前回リリースのマージ記録だけ（中身ゼロ）は乖離ではない（L-27）
    expect(mergeCommitOnly.needs_escalation).toBe(false)
    expect(mergeCommitOnly.warning).toBeNull()
    expect(mergeCommitOnly.changed_files_count).toBe(0)
    expect(mergeCommitOnly.sync_kind).toBe('merge_commit_only')
    expect(mergeCommitOnly.note).toContain('0 file diffs')

    // ファイル差分数が取得できない場合は判定不能としてエスカレーション（fail-closed）
    const unknownFiles = evaluateBranchSync({ status: 'ahead', ahead_by: 1, behind_by: 0 })
    expect(unknownFiles.needs_escalation).toBe(true)

    const contentDiverged = evaluateBranchSync({
      status: 'diverged',
      ahead_by: 1,
      behind_by: 3,
      files: [{ filename: 'public/_headers' }],
    })
    expect(contentDiverged.changed_files_count).toBe(1)
    expect(contentDiverged.sync_kind).toBe('content_diverged')
    expect(contentDiverged.needs_escalation).toBe(true)
  })

  it('enforces dev-only release PRs to main unless explicit exception reason is given', () => {
    const cleanSync = {
      status: 'behind',
      main_ahead_by: 0,
      dev_ahead_by: 10,
      needs_escalation: false,
      warning: null,
    }
    expect(
      validateCreatePrBranchGuard({
        head: 'dev',
        base: 'main',
        branchSync: cleanSync,
      })
    ).toEqual({ allowed: true, override_used: false, reason: null })

    const nonDevHead = validateCreatePrBranchGuard({
      head: 'release/temotobox-v0.2-launch',
      base: 'main',
      branchSync: cleanSync,
    })
    expect(nonDevHead.allowed).toBe(false)
    expect(nonDevHead.reason).toContain('headは "dev" である必要があります')

    const aheadSync = {
      status: 'diverged',
      main_ahead_by: 2,
      dev_ahead_by: 24,
      needs_escalation: true,
      warning: 'origin/main is ahead of origin/dev by 2 commit(s)',
    }
    expect(
      validateCreatePrBranchGuard({
        head: 'dev',
        base: 'main',
        branchSync: aheadSync,
      }).allowed
    ).toBe(false)

    expect(
      validateCreatePrBranchGuard({
        head: 'dev',
        base: 'main',
        branchSync: aheadSync,
        allowException: true,
        exceptionReason: 'ok',
      }).allowed
    ).toBe(false)

    // 中身ゼロのマージ記録だけ main が先行している場合、dev からのリリース PR は許可（L-27）
    const mergeOnlySync = evaluateBranchSync({
      status: 'diverged',
      ahead_by: 1,
      behind_by: 5,
      files: [],
    })
    expect(
      validateCreatePrBranchGuard({ head: 'dev', base: 'main', branchSync: mergeOnlySync })
    ).toEqual({ allowed: true, override_used: false, reason: null })
    // head が dev 以外なら従来どおり拒否
    expect(
      validateCreatePrBranchGuard({ head: 'feat/x', base: 'main', branchSync: mergeOnlySync }).allowed
    ).toBe(false)
    // needs_escalation が立っていなくても、sync_kind が不明で main 先行なら拒否（fail-closed）
    expect(
      validateCreatePrBranchGuard({
        head: 'dev',
        base: 'main',
        branchSync: { main_ahead_by: 1, needs_escalation: false },
      }).allowed
    ).toBe(false)

    const overridden = validateCreatePrBranchGuard({
      head: 'release/emergency',
      base: 'main',
      branchSync: aheadSync,
      allowException: true,
      exceptionReason: 'Human explicitly approved emergency release PR',
    })
    expect(overridden.allowed).toBe(true)
    expect(overridden.override_used).toBe(true)
  })

  it('blocks chained PRs to dev containing unmerged main commits while allowing dedicated sync branches', () => {
    expect(
      validateCreatePrBranchGuard({
        head: 'feat/pii-benchmark',
        base: 'dev',
        headContainsUnmergedMain: false,
      }).allowed
    ).toBe(true)

    const chained = validateCreatePrBranchGuard({
      head: 'feat/pii-benchmark',
      base: 'dev',
      headContainsUnmergedMain: true,
    })
    expect(chained.allowed).toBe(false)
    expect(chained.reason).toContain('同期専用ブランチ')

    expect(
      validateCreatePrBranchGuard({
        head: 'chore/sync-main-to-dev',
        base: 'dev',
        headContainsUnmergedMain: true,
      }).allowed
    ).toBe(true)
  })
})

describe('CI release gate (Layer 3, L-27)', () => {
  const ci = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf-8')

  it('allows content-free main merge commits but still blocks real main-only changes', () => {
    expect(ci).toContain('git merge-base --is-ancestor origin/main origin/dev')
    expect(ci).toContain('git diff --quiet origin/dev...origin/main')
    expect(ci).toMatch(/ERROR: origin\/main contains changes not yet in origin\/dev[\s\S]*exit 1/)
    expect(ci).toContain("release:exception-approved")
  })
})
