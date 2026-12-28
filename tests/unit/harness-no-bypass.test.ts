import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  auditClaudeHarnessSettings,
  auditInstructionSize,
  auditPostmortemClassification,
  auditPreApprovalScope,
} from '../../scripts/audit-org-memory.mjs'
import { evaluatePreToolGuard } from '../../scripts/hooks/pre-tool-guard.mjs'

const ROOT = path.resolve('.')
const run = (tool_name: string, tool_input: object) =>
  evaluatePreToolGuard({ tool_name, tool_input }, { currentBranch: 'feat/x' }).decision
const bash = (command: string) => run('Bash', { command })
const repo = { owner: 'Nakako0281', repo: 'GameCreateTeam' }

const withDir = (files: Record<string, string>, fn: (dir: string) => void) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no-bypass-'))
  try {
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
      fs.writeFileSync(path.join(dir, rel), text)
    }
    fn(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

describe('rules are enforced by the system, not by wording (L-44)', () => {
  it('blocks merging through connector tools as well as gh', () => {
    expect(bash('gh pr merge 178')).toBe('deny')
    expect(run('mcp__9d28019c__merge_pull_request', { ...repo, pullNumber: 178 })).toBe('deny')
    expect(run('mcp__ccd_pr__set_auto_merge', { enabled: true })).toBe('deny')
  })

  it('blocks writing to this repository without a work branch, but leaves other repositories alone', () => {
    expect(run('mcp__x__push_files', { ...repo, branch: 'dev' })).toBe('deny')
    expect(run('mcp__x__create_or_update_file', { ...repo, path: 'a' })).toBe('deny')
    expect(run('mcp__x__push_files', { owner: 'a', repo: 'other' })).toBe('allow')
  })

  it('blocks the ways around the checked CLI', () => {
    for (const command of [
      'gh pr create --base dev',
      'gh pr ready 178',
      'gh issue comment 163 --body x',
      'gh issue edit 163 --title x',
      'gh issue create --title x',
      'gh api -X POST repos/o/r/pulls/1/ccr/ready_for_review',
    ])
      expect(bash(command), command).toBe('deny')
    expect(run('mcp__x__create_pull_request', repo)).toBe('deny')
    expect(run('mcp__x__add_issue_comment', repo)).toBe('deny')
    for (const command of ['gh pr view 178', 'gh issue list', 'node scripts/ops_github.mjs ready-pr 178'])
      expect(bash(command), command).toBe('allow')
  })

  it('fails the audit when the connector tools are no longer wired to the hook', () => {
    expect(auditClaudeHarnessSettings(ROOT)).toEqual([])
    const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf-8'))
    settings.hooks.PreToolUse = settings.hooks.PreToolUse.slice(0, 1)
    withDir({ '.claude/settings.json': JSON.stringify(settings) }, (dir) => {
      expect(auditClaudeHarnessSettings(dir).join('\n')).toContain('must cover mcp__github__merge_pull_request')
    })
  })

  it('caps the total amount of written instructions', () => {
    expect(auditInstructionSize(ROOT)).toEqual([])
    withDir({ 'CLAUDE.md': 'a'.repeat(60), '.claude/skills/x/SKILL.md': 'b'.repeat(41) }, (dir) => {
      expect(auditInstructionSize(dir, 101)).toEqual([])
      expect(auditInstructionSize(dir, 100)[0]).toContain('[InstructionSize]')
    })
  })

  it('stops new tools, extra pages and /en/ before approval', () => {
    expect(auditPreApprovalScope(ROOT)).toEqual([])
    const scope = { tools: 1, pages: 2, forbiddenPageDirs: ['en'] }
    withDir({ 'src/pages/index.astro': '', 'src/pages/tools/a.astro': '', 'src/pages/tools/_draft.astro': '' }, (dir) => {
      expect(auditPreApprovalScope(dir, scope)).toEqual([])
    })
    withDir({ 'src/pages/en/index.astro': '', 'src/pages/tools/a.astro': '', 'src/pages/tools/b.astro': '' }, (dir) => {
      expect(auditPreApprovalScope(dir, scope)).toHaveLength(3)
    })
  })

  it('rejects a new lesson that ends in wording only or has no test', () => {
    const audit = (row: string) => auditPostmortemClassification(row).join('\n')
    const row = (id: number, fix: string) => `| **L-${id}** | 失敗 | 原因 | ${fix} |`
    expect(audit(row(45, '`[Tier C: Principle]` docs/ADR/ADR-005 に書いた'))).toContain('文章だけの対策')
    expect(audit(row(45, '`[Tier C: Principle]` docs/ADR/ADR-005。システムで止められない理由: 意味の判断のため'))).toBe('')
    expect(audit(row(45, '`[Tier B: Harness/CLI]` scripts/a.mjs で止める'))).toContain('テストのパス')
    expect(audit(row(45, '`[Tier B: Harness/CLI]` scripts/a.mjs と tests/unit/a.test.ts'))).toBe('')
  })
})
