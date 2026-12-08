import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { evaluatePreToolGuard, isProtectedFilePath } from '../../scripts/hooks/pre-tool-guard.mjs'

/**
 * Issue #119: 別の作業フォルダ（git worktree）でもローカルガードが働くことを、実物の worktree で検証する。
 * repo = feat/a、wt-dev = dev、wt-feat = feat/b をチェックアウトした状態を作る。
 */
const GUARD = path.resolve(__dirname, '../../scripts/hooks/pre-tool-guard.mjs')
let root = ''
let repo = ''
let wtDev = ''
let wtFeat = ''

function git(cwd: string, ...args: string[]) {
  const res = spawnSync(
    'git',
    ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf-8' }
  )
  if (res.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${res.stderr}`)
  return res.stdout.trim()
}

beforeAll(() => {
  // Git Bash でも Windows でも同じ文字列で扱えるよう、区切りは / に統一する
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'))).replaceAll('\\', '/')
  repo = `${root}/repo`
  wtDev = `${root}/wt-dev`
  wtFeat = `${root}/wt-feat`
  fs.mkdirSync(`${repo}/scripts/hooks`, { recursive: true })
  git(repo, 'init', '-q', '-b', 'dev')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'init')
  git(repo, 'switch', '-q', '-c', 'feat/a')
  git(repo, 'worktree', 'add', '-q', wtDev, 'dev')
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/b', wtFeat)
}, 30000)

afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const readBranch = (dir: string) => {
  const res = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir, encoding: 'utf-8' })
  return res.status === 0 ? res.stdout.trim() : ''
}

function decide(command: string, cwd = repo, tool_name = 'Bash') {
  return evaluatePreToolGuard(
    { tool_name, tool_input: { command }, cwd },
    { repoRoot: repo, resolveBranch: readBranch }
  ).decision
}

describe('pre-tool-guard across git worktrees (Issue #119)', () => {
  it('protects the same files in any folder, whatever the path style', () => {
    for (const p of [
      'D:\\work\\wt\\AGENTS.md',
      'D:/work/wt/public/_headers',
      '/home/u/wt/.github/workflows/ci.yml',
      '/home/u/wt/scripts/hooks/pre-tool-guard.mjs',
      '/home/u/wt/src/x/../pages/privacy.astro',
    ]) {
      expect(isProtectedFilePath(p), p).toBe(true)
    }
    for (const p of ['D:/work/wt/src/pages/index.astro', 'D:/work/wt/docs/my-agents.md', 'D:/work/public/_headers.bak']) {
      expect(isProtectedFilePath(p), p).toBe(false)
    }
  })

  it('denies commits and pushes that land on main/dev in another folder', () => {
    for (const cmd of [
      `cd ${wtDev} && git commit -m x`,
      `cd "${wtDev}" && git push`,
      'cd ../wt-dev; git commit -m x',
      `git -C ${wtDev} commit -m x`,
      'git -C ../wt-dev push origin HEAD',
      `git -C ${wtFeat} push origin main`,
      'git -c a.b=c push origin +HEAD:dev',
      'FOO=1 git -C ../wt-dev commit -m x',
      'git switch dev && git commit -m x',
    ]) {
      expect(decide(cmd), cmd).toBe('deny')
    }
    expect(decide(`Set-Location -Path "${wtDev}"; git commit -m x`, repo, 'PowerShell')).toBe('deny')
    expect(decide(`& git -C "${wtDev}" commit -m x`, repo, 'PowerShell')).toBe('deny')
  })

  it('judges by the folder the command runs in, not by the project folder', () => {
    expect(decide('git commit -m x', wtDev)).toBe('deny')
    expect(decide('git commit -m x', wtFeat)).toBe('allow')
    expect(decide(`cd ${wtFeat} && git commit -m x`, wtDev)).toBe('allow')
    // ( ) の中の cd は外に影響しない
    expect(decide(`(cd ${wtFeat} && ls) && git commit -m x`, wtDev)).toBe('deny')
    expect(decide(`(cd ${wtFeat}); git commit -m x`, wtDev)).toBe('deny')
  })

  it('does not mistake a redirection for the pushed branch', () => {
    for (const cmd of ['git push origin 2>&1 | tail -1', 'git push origin > log.txt', 'git push origin 2>> log.txt']) {
      expect(decide(cmd, wtDev), cmd).toBe('deny')
      expect(decide(cmd, wtFeat), cmd).toBe('allow')
    }
  })

  it('looks inside blocks, assignments, and wrapped commands', () => {
    const ps = (cmd: string, cwd: string) => decide(cmd, cwd, 'PowerShell')
    for (const cmd of [
      'git add -A; if ($?) { git commit -m x }',
      'if ($?) {git commit -m x}',
      'if ($LASTEXITCODE -eq 0) { git push origin dev }',
      'try { git push origin main } catch {}',
      '$out = git push origin main 2>&1',
      'git `\n  commit -m x',
    ]) {
      expect(ps(cmd, wtDev), cmd).toBe('deny')
    }
    expect(ps('git add -A; if ($?) { git commit -m x }', wtFeat)).toBe('allow')
    // PowerShell では末尾の \ はエスケープではない
    expect(ps(`cd "${wtDev.replaceAll('/', path.sep)}${path.sep}"; git commit -m x`, repo)).toBe('deny')

    for (const cmd of [
      'timeout 60 git push origin main',
      'out=$(git push origin main 2>&1)',
      `git -C ${wtDev} \\\n  commit -m x`,
      '(gh pr merge 1)',
      'GH_TOKEN=x gh pr merge 1',
    ]) {
      expect(decide(cmd), cmd).toBe('deny')
    }
  })

  it('still sees commands after a heredoc whose body contains an apostrophe', () => {
    const heredoc = "git commit -q -F - <<'EOF'\nfix: don't break\nEOF\n"
    expect(decide(`${heredoc}git push origin main`, wtFeat)).toBe('deny')
    expect(decide(`${heredoc}git push -u origin feat/b`, wtFeat)).toBe('allow')
    expect(decide(heredoc, wtDev)).toBe('deny')
    // 本文がそのまま実行される場合も、これまでどおり止める
    expect(decide("bash <<'EOF'\ngit push origin main\nEOF", wtFeat)).toBe('deny')
  })

  it('judges a push target given by a variable as the current branch', () => {
    const cmd = 'git push -u origin "$(git branch --show-current)"'
    expect(decide(cmd, wtDev)).toBe('deny')
    expect(decide(cmd, wtFeat)).toBe('allow')
  })

  it('follows a switch away from dev without trusting the new branch name', () => {
    const cmd = 'git switch dev && git pull && git switch -c feat/new && git commit -m x'
    expect(decide(cmd, wtFeat)).toBe('allow')
    expect(decide(cmd, wtDev)).toBe('deny')
  })

  it('denies pushes that would update every branch', () => {
    for (const cmd of ['git push origin dev>/dev/null', 'git push --all origin', 'git push --mirror', "git push origin 'refs/heads/*'", 'git push origin +main']) {
      expect(decide(cmd), cmd).toBe('deny')
    }
  })

  it('asks when the target folder or branch cannot be determined', () => {
    for (const cmd of [
      'cd "$SOMEWHERE" && git commit -m x',
      `cd ${root}/missing && git push`,
      `git --git-dir=${wtDev}/.git commit -m x`,
      'GIT_DIR=x git push',
    ]) {
      expect(decide(cmd), cmd).toBe('ask')
    }
  })

  it('asks for main merges and protected-file writes reached through another folder', () => {
    expect(decide(`git -C ${wtFeat} merge origin/main`)).toBe('ask')
    expect(decide('cd scripts/hooks && rm pre-tool-guard.mjs')).toBe('ask')
    expect(decide(`cp x ${wtFeat}/public/_headers`)).toBe('ask')
    expect(decide('cd scripts && rm -r hooks')).toBe('ask')
    expect(decide('cp {a,b} public/_headers')).toBe('ask')
    for (const cmd of [
      'git diff > AGENTS.md',
      'git --no-pager diff > AGENTS.md',
      'git -C . diff origin/dev > public/_headers',
      'git merge -m "" origin/main',
    ]) {
      expect(decide(cmd), cmd).toBe('ask')
    }
  })

  it('keeps everyday commands on work branches free of prompts', () => {
    for (const cmd of [
      'git commit -m "fix(ops): a (b) & c"',
      'npm test > out.txt 2>&1 && git commit -m x',
      'git push -u origin feat/a',
      'git push origin HEAD:feat/a',
      "git push origin 'refs/tags/*'",
      'cd "$SOMEWHERE" && git push -u origin feat/a',
      'git switch -c feat/z dev && git commit -m x',
      'git checkout dev -- README.md && git commit -m x',
      'git fetch origin dev && git merge origin/dev',
      'cd scripts/hooks && ls 2>/dev/null',
      'git commit -m "mention AGENTS.md" 2>&1 | tail -1',
      'git diff AGENTS.md > diff.txt',
    ]) {
      expect(decide(cmd), cmd).toBe('allow')
    }
  })

  it('works end to end as the hook process', () => {
    const run = (payload: object | string, guard = GUARD) => {
      const res = spawnSync(process.execPath, [guard], {
        input: typeof payload === 'string' ? payload : JSON.stringify(payload),
        encoding: 'utf-8',
        env: { ...process.env, CLAUDE_PROJECT_DIR: repo },
      })
      expect(res.status).toBe(0)
      return res.stdout ? JSON.parse(res.stdout).hookSpecificOutput.permissionDecision : 'allow'
    }
    const commit = { tool_name: 'Bash', tool_input: { command: 'git commit -m x' } }
    expect(run({ ...commit, cwd: wtDev })).toBe('deny')
    expect(run({ ...commit, cwd: wtFeat })).toBe('allow')
    expect(run({ tool_name: 'Edit', tool_input: { file_path: `${wtFeat}/AGENTS.md` }, cwd: repo })).toBe('ask')

    // 壊れた入力は確認へ倒す
    expect(run('')).toBe('ask')
    expect(run('{oops')).toBe('ask')

    // ジャンクション / シンボリックリンク経由で起動しても素通りしない
    const link = `${root}/hooks-link`
    fs.symlinkSync(path.dirname(GUARD), link, 'junction')
    expect(run({ ...commit, cwd: wtDev }, `${link}/pre-tool-guard.mjs`)).toBe('deny')
  })
})
