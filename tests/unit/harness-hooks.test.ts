import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { auditClaudeHarnessSettings } from '../../scripts/audit-org-memory.mjs'
import { buildSessionStartOutput } from '../../scripts/hooks/session-start.mjs'
import {
  evaluatePreToolGuard,
  isProtectedFilePath,
  toClaudeHookOutput,
} from '../../scripts/hooks/pre-tool-guard.mjs'

const bash = (command: string) => ({ tool_name: 'Bash', tool_input: { command } })

describe('Claude Code harness hooks (Layer 1)', () => {
  describe('session-start hook', () => {
    it('stays silent on clean work branch with synchronized main/dev', () => {
      expect(
        buildSessionStartOutput({
          currentBranch: 'feat/example-tool',
          mainAheadBy: 0,
          devAheadBy: 5,
        })
      ).toEqual({})
    })

    it('injects additionalContext when origin/main is ahead of origin/dev or on protected branch', () => {
      const out = buildSessionStartOutput({
        currentBranch: 'dev',
        mainAheadBy: 2,
        devAheadBy: 12,
      })
      expect(out.hookSpecificOutput?.hookEventName).toBe('SessionStart')
      const msg = out.hookSpecificOutput?.additionalContext || ''
      expect(msg).toContain('origin/main is ahead of origin/dev by 2 commit(s)')
      expect(msg).toContain('protected branch "dev"')
    })

    it('does not alert when main is ahead only by content-free merge commits (L-27)', () => {
      expect(
        buildSessionStartOutput({
          currentBranch: 'feat/x',
          mainAheadBy: 1,
          devAheadBy: 3,
          mainHasContentDiff: false,
        })
      ).toEqual({})
      // 差分有無が不明（未指定）なら従来どおり警告する（fail-closed）
      expect(
        buildSessionStartOutput({ currentBranch: 'feat/x', mainAheadBy: 1, devAheadBy: 3 })
          .hookSpecificOutput?.additionalContext
      ).toContain('origin/main is ahead')
    })
  })

  describe('pre-tool-guard hook', () => {
    const repoRoot = 'C:\\Users\\example\\repo'

    it('identifies protected constitutional, harness, CI, and legal files across OS path formats', () => {
      expect(isProtectedFilePath(`${repoRoot}\\AGENTS.md`, repoRoot)).toBe(true)
      expect(isProtectedFilePath(`${repoRoot}\\CLAUDE.md`, repoRoot)).toBe(true)
      expect(
        isProtectedFilePath('c:/users/example/repo/.claude/settings.json', repoRoot)
      ).toBe(true)
      expect(isProtectedFilePath('.claude/rules/OPERATIONS.md', repoRoot)).toBe(true)
      expect(isProtectedFilePath('scripts\\hooks\\pre-tool-guard.mjs', repoRoot)).toBe(true)
      expect(isProtectedFilePath('.github/workflows/ci.yml', repoRoot)).toBe(true)
      expect(isProtectedFilePath('public/_headers', repoRoot)).toBe(true)
      expect(isProtectedFilePath('src/pages/privacy.astro', repoRoot)).toBe(true)
      expect(isProtectedFilePath('src/pages/terms.astro', repoRoot)).toBe(true)
      // ユーザー全体設定もリポジトリ外で保護する
      expect(isProtectedFilePath('C:\\Users\\example\\.claude\\CLAUDE.md', repoRoot)).toBe(true)
      expect(isProtectedFilePath('C:\\Users\\example\\.claude\\settings.json', repoRoot)).toBe(true)

      expect(isProtectedFilePath(`${repoRoot}\\src\\pages\\index.astro`, repoRoot)).toBe(false)
      expect(isProtectedFilePath('docs/STATE.md', repoRoot)).toBe(false)
      expect(isProtectedFilePath('scripts/ops_github.mjs', repoRoot)).toBe(false)
      expect(isProtectedFilePath('.claude/skills/daily-ops/SKILL.md', repoRoot)).toBe(false)
    })

    it('asks for human approval on protected file writes and allows normal files', () => {
      for (const tool_name of ['Write', 'Edit', 'MultiEdit']) {
        const res = evaluatePreToolGuard(
          { tool_name, tool_input: { file_path: `${repoRoot}\\.claude\\settings.json` } },
          { currentBranch: 'feat/x', repoRoot }
        )
        expect(res.decision, tool_name).toBe('ask')
      }

      const normalWrite = evaluatePreToolGuard(
        { tool_name: 'Write', tool_input: { file_path: `${repoRoot}\\src\\lib\\tools\\sample.ts` } },
        { currentBranch: 'feat/x', repoRoot }
      )
      expect(normalWrite.decision).toBe('allow')
    })

    it('denies direct pushes/commits to main/dev and self-merging PRs', () => {
      const denyCommands = [
        { cmd: 'git push origin main', branch: 'feat/x' },
        { cmd: 'git push --force origin dev', branch: 'feat/x' },
        { cmd: 'git push origin HEAD:refs/heads/main', branch: 'feat/x' },
        { cmd: 'git push', branch: 'dev' },
        { cmd: 'git push origin HEAD', branch: 'main' },
        { cmd: 'git commit -m "oops"', branch: 'main' },
        { cmd: 'git commit -m "oops"', branch: 'dev' },
        { cmd: 'gh pr merge 64 --squash', branch: 'feat/x' },
        { cmd: 'gh pr create --base main --title "release"', branch: 'feat/x' },
        {
          cmd: 'node -e "fetch(\'https://api.github.com/repos/o/r/pulls/64/merge\')"',
          branch: 'feat/x',
        },
      ]

      for (const { cmd, branch } of denyCommands) {
        const res = evaluatePreToolGuard(bash(cmd), { currentBranch: branch, repoRoot })
        expect(res.decision, `Expected deny for: ${cmd} (branch=${branch})`).toBe('deny')
      }

      // PowerShell ツールにも同じ境界を適用する
      const ps = evaluatePreToolGuard(
        { tool_name: 'PowerShell', tool_input: { command: 'git push origin main' } },
        { currentBranch: 'feat/x', repoRoot }
      )
      expect(ps.decision).toBe('deny')
    })

    it('asks for main merges, main PRs, exception flags, and shell mutations of protected files', () => {
      const askCommands = [
        'git merge origin/main',
        'git rebase main',
        'node scripts/ops_github.mjs create-pr release/v1 "release" body.md main',
        'node scripts/ops_github.mjs create-pr feat/x "release" body.md --base main',
        'node scripts/ops_github.mjs create-pr dev "release" body.md dev --allow-exception --reason "approved"',
        'Set-Content -Path .claude/settings.json -Value "{}"',
        'echo x >> CLAUDE.md',
        'rm -rf /tmp/unsafe-dir',
      ]

      for (const cmd of askCommands) {
        const res = evaluatePreToolGuard(bash(cmd), { currentBranch: 'feat/x', repoRoot })
        expect(res.decision, `Expected ask for: ${cmd}`).toBe('ask')
      }
    })

    it('allows normal development commands including sync-main branch pushes and read-only checks', () => {
      const allowCommands = [
        'git push -u origin chore/sync-main-to-dev',
        'git push -u origin feat/governance-harness-and-rule-budget',
        'git commit -m "docs: explain merge main policy"',
        'Get-Content AGENTS.md',
        'node scripts/ops_github.mjs create-pr feat/x "feat: add tool" body.md dev',
        'npm run check:all',
        'rm -rf dist dist-ads',
      ]

      for (const cmd of allowCommands) {
        const res = evaluatePreToolGuard(bash(cmd), { currentBranch: 'feat/x', repoRoot })
        expect(res.decision, `Expected allow for: ${cmd}`).toBe('allow')
      }
    })

    it('ignores tools outside the guarded set', () => {
      expect(
        evaluatePreToolGuard(
          { tool_name: 'Read', tool_input: { file_path: `${repoRoot}\\AGENTS.md` } },
          { currentBranch: 'main', repoRoot }
        ).decision
      ).toBe('allow')
    })

    it('maps decisions to Claude Code output and never auto-approves', () => {
      expect(toClaudeHookOutput({ decision: 'allow' })).toBeNull()
      expect(toClaudeHookOutput({ decision: 'deny', reason: 'r' })?.hookSpecificOutput).toEqual({
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'r',
      })
      expect(
        toClaudeHookOutput({ decision: 'ask', reason: 'r' })?.hookSpecificOutput.permissionDecision
      ).toBe('ask')
    })
  })

  describe('auditClaudeHarnessSettings (L-26)', () => {
    const mk = (settings: unknown) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-'))
      fs.mkdirSync(path.join(dir, '.claude'))
      fs.mkdirSync(path.join(dir, 'scripts', 'hooks'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'scripts/hooks/session-start.mjs'), '')
      fs.writeFileSync(path.join(dir, 'scripts/hooks/pre-tool-guard.mjs'), '')
      if (settings !== undefined) {
        fs.writeFileSync(
          path.join(dir, '.claude/settings.json'),
          typeof settings === 'string' ? settings : JSON.stringify(settings)
        )
      }
      return dir
    }

    it('passes on the real repository settings', () => {
      expect(auditClaudeHarnessSettings(path.resolve(__dirname, '../..'))).toEqual([])
    })

    it('fails closed when settings are missing, invalid, disabled, or under-wired', () => {
      expect(auditClaudeHarnessSettings(mk(undefined))[0]).toContain('Missing')
      expect(auditClaudeHarnessSettings(mk('{oops'))[0]).toContain('Invalid JSON')
      const narrow = auditClaudeHarnessSettings(
        mk({
          disableAllHooks: true,
          hooks: {
            PreToolUse: [
              { matcher: 'Bash', hooks: [{ type: 'command', command: 'node scripts/hooks/pre-tool-guard.mjs' }] },
            ],
          },
        })
      ).join('\n')
      expect(narrow).toContain('disableAllHooks')
      expect(narrow).toContain('SessionStart must run')
      expect(narrow).toContain('matcher must include PowerShell')
      expect(narrow).toContain('matcher must include Edit')
    })
  })

  describe('.claude/settings.json wiring', () => {
    const settings = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../.claude/settings.json'), 'utf-8')
    )

    it('runs the session-start and pre-tool-guard hooks for every guarded tool', () => {
      const start = JSON.stringify(settings.hooks.SessionStart)
      expect(start).toContain('scripts/hooks/session-start.mjs')

      const pre = settings.hooks.PreToolUse.find((h: { hooks: { command: string }[] }) =>
        h.hooks.some((c) => c.command.includes('scripts/hooks/pre-tool-guard.mjs'))
      )
      expect(pre).toBeTruthy()
      const matched = String(pre.matcher).split('|')
      for (const tool of ['Bash', 'PowerShell', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
        expect(matched, tool).toContain(tool)
      }
    })
  })
})
