#!/usr/bin/env node
/**
 * Claude Code PreToolUse Hook（.claude/settings.json から起動）
 * Bash / PowerShell / Write / Edit / MultiEdit / NotebookEdit の実行前に機械的境界（main/dev直Push・自己マージ遮断、
 * 保護ファイル編集・main宛てPR作成・main巻き込みマージの強制人間確認）を強制する。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PROTECTED_EXACT_PATHS = new Set([
  'agents.md',
  'claude.md',
  '.claude/rules/operations.md',
  '.claude/settings.json',
  'public/_headers',
  'src/pages/privacy.astro',
  'src/pages/terms.astro',
])

const PROTECTED_DIR_PREFIXES = ['scripts/hooks/', '.github/workflows/', '.claude/rules/']

const PROTECTED_PATH_FRAGMENTS = [
  '.claude/settings.json',
  '.claude/rules/',
  'scripts/hooks',
  '.github/workflows',
  'public/_headers',
  'src/pages/privacy.astro',
  'src/pages/terms.astro',
]

const SHELL_WRITE_OR_DELETE_RE =
  /(?:>>?|Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|\brm\b|\bdel\b|\bmv\b|\bcp\b|\bsed\s+-i|\btee\b|\btruncate\b|writeFile(?:Sync)?|appendFile(?:Sync)?|unlink(?:Sync)?|rmSync)/i

const SAFE_CLEANUP_TARGETS = new Set([
  'dist',
  './dist',
  'dist-ads',
  './dist-ads',
  'node_modules',
  './node_modules',
])

function normalizePosix(value) {
  return String(value || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()
}

/**
 * 保護ファイルかどうかを、置かれているフォルダに関係なく末尾のパスで判定する（Issue #119 案A）。
 * 別の作業フォルダ（git worktree）やユーザー全体設定（~/.claude/）も対象。他プロジェクトの同名ファイルでも確認が出る。
 */
export function isProtectedFilePath(targetPath) {
  const norm = normalizePosix(targetPath)
  if (!norm) return false
  const anchored = `/${path.posix.normalize(norm)}`
  return (
    [...PROTECTED_EXACT_PATHS].some((exact) => anchored.endsWith(`/${exact}`)) ||
    PROTECTED_DIR_PREFIXES.some((prefix) => `${anchored}/`.includes(`/${prefix}`))
  )
}

/** ヒアドキュメントの本文を除く。本文中の don't などの引用符で、後続コマンドの区切りを見失わないため */
function stripHeredocBodies(cmd) {
  return cmd.replace(/(<<-?\s*(['"]?)(\w+)\2[^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\3(?=\s|\)|$)/g, '$1')
}

/** { の直後に空白があるか、} までに空白を含めばブロック。{a,b} のようなブレース展開は区切らない */
function opensBlock(cmd, i) {
  if (i > 0 && !/[\s);&|]/.test(cmd[i - 1])) return false
  const end = cmd.indexOf('}', i)
  return /\s/.test(end === -1 ? cmd.slice(i) : cmd.slice(i, end))
}

function splitCommandSegments(rawCmd, { powershell = false } = {}) {
  // PowerShell のエスケープ文字は ` で、\ はただのパス区切り
  const escapeChar = powershell ? '`' : '\\'
  const cmd = rawCmd.replace(powershell ? /`\r?\n/g : /\\\r?\n/g, ' ')
  const segments = []
  let blockDepth = 0
  let cur = ''
  let quote = null
  let escaped = false

  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i]
    const next = cmd[i + 1]

    if (escaped) {
      cur += ch
      escaped = false
      continue
    }
    if (ch === escapeChar && quote !== "'") {
      cur += ch
      escaped = true
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
      cur += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
      continue
    }
    if (ch === ';' || ch === '\n' || ch === '\r') {
      if (cur.trim()) segments.push(cur.trim())
      cur = ''
      continue
    }
    if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
      if (cur.trim()) segments.push(cur.trim())
      cur = ''
      i += 1
      continue
    }
    // 単独の & （バックグラウンド実行 / PowerShell の呼び出し演算子）。2>&1 や &> は区切りではない
    const isBareAmpersand = ch === '&' && next !== '>' && cmd[i - 1] !== '>' && cmd[i - 1] !== '<'
    const isBlockStart = ch === '{' && opensBlock(cmd, i)
    const isBlockEnd = ch === '}' && blockDepth > 0
    if (isBlockStart) blockDepth += 1
    if (isBlockEnd) blockDepth -= 1
    if (ch === '|' || isBareAmpersand || isBlockStart || isBlockEnd) {
      if (cur.trim()) segments.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  if (cur.trim()) segments.push(cur.trim())
  return segments
}

function tokenizeSegment(segment) {
  const tokens = []
  let cur = ''
  let quote = null
  let hadToken = false

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        cur += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      hadToken = true
      continue
    }
    if (/\s/.test(ch)) {
      if (hadToken || cur.length > 0) {
        tokens.push(cur)
        cur = ''
        hadToken = false
      }
      continue
    }
    cur += ch
    hadToken = true
  }
  if (hadToken || cur.length > 0) {
    tokens.push(cur)
  }
  return tokens
}

const COMMAND_WRAPPERS = new Set(['!', '{', 'if', 'then', 'else', 'do', 'while', 'until', 'time', 'command', 'exec', 'env', 'sudo', 'nohup'])
const ENV_ASSIGNMENT_RE = /^[A-Za-z_]\w*=/
const GIT_OPTIONS_WITH_VALUE = new Set(['-c', '--namespace', '--super-prefix', '--config-env', '--exec-path'])
const CHANGE_DIR_COMMANDS = new Set(['cd', 'chdir', 'pushd', 'sl', 'set-location', 'push-location'])
const RETURN_DIR_COMMANDS = new Set(['popd', 'pop-location'])

/** 先頭の括弧・環境変数の代入・sudo などを除き、実際のコマンドから始まるトークン列にする */
function stripCommandPrefix(tokens) {
  const rest = [...tokens]
  const env = []
  while (rest.length > 0) {
    // out=$(git ...) と $(git ...) は中のコマンドを見る
    const head = rest[0].replace(/^(?:[A-Za-z_]\w*=)?\$\(+/, '').replace(/^\(+/, '')
    if (head === '' || COMMAND_WRAPPERS.has(head)) {
      rest.shift()
    } else if (head === 'timeout') {
      rest.shift()
      while (rest.length > 1 && /^(?:-|\d)/.test(rest[0])) rest.shift()
    } else if (head.startsWith('$') && rest[1] === '=') {
      // PowerShell の $out = git ...
      rest.splice(0, 2)
    } else if (ENV_ASSIGNMENT_RE.test(head)) {
      env.push(head)
      rest.shift()
    } else {
      rest[0] = head
      break
    }
  }
  return { env, command: rest }
}

/** シェル上の移動先を絶対パスにする。変数展開などで特定できない、または存在しない場合は null */
function resolveShellDir(baseDir, target) {
  let dir = String(target ?? '').replace(/\)+$/, '')
  if (dir === '' || dir === '~') dir = os.homedir()
  else if (/^~[\\/]/.test(dir)) dir = path.join(os.homedir(), dir.slice(2))
  if (dir === '-' || /[$`%*?]/.test(dir)) return null
  if (process.platform === 'win32') {
    // Git Bash の /c/Users/... 形式。/tmp など他の / 始まりは実体を特定できない
    const drive = /^\/([a-z])(?:\/|$)/i.exec(dir)
    if (drive) dir = `${drive[1]}:/${dir.slice(3)}`
    else if (dir.startsWith('/')) return null
  }
  if (!path.isAbsolute(dir) && !baseDir) return null
  const resolved = path.resolve(baseDir || '', dir)
  return fs.existsSync(resolved) ? resolved : null
}

/** 2>&1 や > log.txt などのリダイレクトを分離する（Push 先のブランチ名と誤読しないため） */
function splitRedirections(tokens) {
  const args = []
  const writeTargets = []
  for (let i = 0; i < tokens.length; i++) {
    const m = /^(?:\d*|&|\*)(>>?|<)(.*)$/.exec(tokens[i])
    if (!m) {
      args.push(tokens[i])
      continue
    }
    const target = m[2] === '' ? tokens[(i += 1)] : m[2]
    if (m[1] !== '<' && target && !target.startsWith('&')) writeTargets.push(target)
  }
  return { args, writeTargets }
}

/** git のグローバルオプション（-C など）を読み飛ばし、サブコマンドと実際の対象フォルダを返す */
function parseGitCommand({ env, command }, shellDir) {
  const exe = String(command[0] || '').replace(/\\/g, '/').split('/').pop().toLowerCase()
  if (exe !== 'git' && exe !== 'git.exe') return null

  let dir = shellDir
  // --git-dir などで対象を差し替えている場合は特定できない扱い（人間確認）にする
  let overridden = env.some((e) => /^GIT_(?:DIR|WORK_TREE)=/.test(e))
  let i = 1
  for (; i < command.length && command[i].startsWith('-'); i++) {
    const opt = command[i]
    if (opt === '-C') {
      i += 1
      dir = resolveShellDir(dir, command[i])
    } else if (/^--(?:git-dir|work-tree)(?:=|$)/.test(opt)) {
      overridden = true
      if (!opt.includes('=')) i += 1
    } else if (GIT_OPTIONS_WITH_VALUE.has(opt)) {
      i += 1
    }
  }
  const { args, writeTargets } = splitRedirections(
    command
      .slice(i + 1)
      .filter((t) => !/^\)+$/.test(t))
      .map((t) => t.replace(/\)+$/, ''))
  )
  return {
    subcommand: String(command[i] || '').replace(/\)+$/, ''),
    args,
    writeTargets,
    dir: overridden ? null : dir,
  }
}

/** cd などによる移動と ( ) の範囲を追い、各コマンドが実際に動くフォルダを求める */
function createDirTracker(initialDir) {
  let dir = initialDir
  const stack = []
  return {
    get dir() {
      return dir
    },
    enter(segment) {
      const bare = segment.replace(/"[^"]*"|'[^']*'/g, '')
      const net = (bare.match(/\(/g) || []).length - (bare.match(/\)/g) || []).length
      const before = dir
      for (let n = 0; n < net; n++) stack.push(before)
      return () => {
        if (net === 0 && /^\(/.test(bare)) dir = before
        for (let n = 0; n < -net && stack.length > 0; n++) dir = stack.pop()
      }
    },
    apply(command) {
      const name = String(command[0] || '').toLowerCase()
      if (RETURN_DIR_COMMANDS.has(name)) dir = null
      if (CHANGE_DIR_COMMANDS.has(name)) {
        dir = resolveShellDir(dir, command.slice(1).find((t) => t !== '--' && !/^-[A-Za-z]/.test(t)))
      }
    },
  }
}

/** git switch / checkout の移動先。ブランチの移動と断定できなければ null */
function readSwitchTarget({ subcommand, args }) {
  if ((subcommand !== 'switch' && subcommand !== 'checkout') || args.includes('--')) return null
  // 新規作成（-c feat/x dev）の dev は起点であって移動先ではない
  const createIdx = args.findIndex((t) => /^(?:-[cCbB]|--create|--force-create|--orphan)$/.test(t))
  if (createIdx >= 0) return args[createIdx + 1] || null
  const target = args.find((t) => !t.startsWith('-')) || null
  // git checkout <名前> はファイルの復元かもしれないので、main / dev 以外は移動とみなさない
  return subcommand === 'switch' || target === 'main' || target === 'dev' ? target : null
}

function isProtectedBranchRefTarget(token) {
  const cleaned = String(token || '').trim()
  if (!cleaned || cleaned.startsWith('-')) return false
  const target = cleaned
    .replace(/\d*>.*$/, '')
    .replace(/^.*:/, '')
    .replace(/^\+/, '')
  return /^(?:(?:refs\/)?heads\/)?(?:main|dev)$/.test(target) || (target.includes('*') && !target.startsWith('refs/tags/'))
}

/** push 先の判定。'protected' / 'current-branch'（現在のブランチ次第） / 'other' */
function classifyGitPush(args) {
  const positional = []
  for (let i = 0; i < args.length; i++) {
    const t = args[i]
    if (t === '-o' || t === '--push-option' || t === '--repo' || t === '--receive-pack') {
      i += 1
      continue
    }
    if (t === '--all' || t === '--branches' || t === '--mirror') return 'protected'
    if (t.startsWith('-')) continue
    positional.push(t)
  }

  // positional[0] = remote, positional[1..] = refspecs
  const refspecs = positional.slice(1)
  if (refspecs.some((t) => isProtectedBranchRefTarget(t))) return 'protected'
  if (refspecs.length === 0 || refspecs.some((t) => /^\+?(?:HEAD|@)$|[$`]/.test(t))) return 'current-branch'
  return 'other'
}

function targetsMainMergeOrRebase({ subcommand, args }) {
  if (subcommand !== 'merge' && subcommand !== 'rebase') return false
  for (let i = 0; i < args.length; i++) {
    const t = args[i]
    if (t === '-m' || t === '--strategy' || t === '-s' || t === '--onto') {
      i += 1
      continue
    }
    if (t.startsWith('-')) continue
    if (t === 'main' || t === 'origin/main' || t === 'refs/heads/main') {
      return true
    }
  }
  return false
}

function targetsMainPullRequest(tokens) {
  const joined = tokens.join(' ')
  const isOpsCreatePr =
    tokens.includes('create-pr') && joined.includes('ops_github')
  const isGhPrCreate =
    tokens[0] === 'gh' && tokens[1] === 'pr' && tokens[2] === 'create'

  if (!isOpsCreatePr && !isGhPrCreate) return false

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === '--base=main' || t === '-Bmain') return true
    if ((t === '--base' || t === '-B') && tokens[i + 1] === 'main') {
      return true
    }
  }

  if (isOpsCreatePr) {
    const idx = tokens.indexOf('create-pr')
    const positionalAfterCmd = []
    for (let i = idx + 1; i < tokens.length; i++) {
      const t = tokens[i]
      if (t.startsWith('--')) {
        if (!t.includes('=') && i + 1 < tokens.length && (t === '--base' || t === '--body' || t === '--reason')) {
          i += 1
        }
        continue
      }
      positionalAfterCmd.push(t)
    }
    // create-pr <head> <title> <body> [base]
    if (positionalAfterCmd[3] === 'main') {
      return true
    }
  }

  return false
}

function isDangerousRmOrRemoveItem(tokens) {
  if (tokens[0] === 'rm') {
    const flags = tokens.filter((t) => t.startsWith('-')).join('')
    const hasRecursive = flags.includes('r') || flags.includes('R') || tokens.includes('--recursive')
    const hasForce = flags.includes('f') || tokens.includes('--force')
    if (hasRecursive && hasForce) {
      const targets = tokens
        .slice(1)
        .filter((t) => !t.startsWith('-'))
        .map((t) => normalizePosix(t))
      if (targets.length === 0) return true
      return targets.some((t) => !SAFE_CLEANUP_TARGETS.has(t))
    }
  }

  if (tokens[0]?.toLowerCase() === 'remove-item') {
    const lower = tokens.map((t) => t.toLowerCase())
    if (lower.includes('-recurse') && lower.includes('-force')) {
      const targets = tokens
        .slice(1)
        .filter((t) => !t.startsWith('-'))
        .map((t) => normalizePosix(t))
      if (targets.length === 0) return true
      return targets.some((t) => !SAFE_CLEANUP_TARGETS.has(t))
    }
  }

  return false
}

function isShellProtectedFileMutation(segment, tokens, git, shellDir) {
  if (!SHELL_WRITE_OR_DELETE_RE.test(segment)) return false
  // git commit -m "..." などはシェル書き込み操作ではない
  const isProtectedTarget = (t) => isProtectedFilePath(shellDir ? path.resolve(shellDir, t) : t)
  if (git && ['commit', 'add', 'status', 'diff'].includes(git.subcommand)) {
    // ただし git diff > AGENTS.md のようなリダイレクト先は確認する
    return git.writeTargets.some(isProtectedTarget)
  }
  const lowerSeg = segment.replace(/\\/g, '/').toLowerCase()
  for (const frag of PROTECTED_PATH_FRAGMENTS) {
    if (lowerSeg.includes(frag)) return true
  }
  if (/(?:^|[\s/"'])agents\.md(?=$|[\s"';>])/i.test(lowerSeg)) return true
  if (/(?:^|[\s/"'])claude\.md(?=$|[\s"';>])/i.test(lowerSeg)) return true
  // cd scripts/hooks && rm x.mjs のように、移動後の相対パスで指定された場合（2>/dev/null などは書き込みとみなさない）
  const withoutDiscards = segment.replace(/\d*>+\s*(?:&\d|\/dev\/null|\$null)/gi, '')
  if (!shellDir || !SHELL_WRITE_OR_DELETE_RE.test(withoutDiscards)) return false
  const { args, writeTargets } = splitRedirections(tokens.slice(1).map((t) => t.replace(/\)+$/, '')))
  return [...args.filter((t) => t !== '' && !t.startsWith('-')), ...writeTargets].some(isProtectedTarget)
}

const PROTECTED_PUSH_REASON =
  'main / dev ブランチへの直接 git push（--force 含む）は組織ハーネスにより禁止されています。作業ブランチへ Push してください。'

const FILE_WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])

/**
 * 判定結果を Claude Code の PreToolUse フック出力へ変換する。
 * allow は何も出力しない（通常の権限確認をそのまま通すため。自動承認はしない）。
 */
export function toClaudeHookOutput(result) {
  if (!result || result.decision === 'allow') return null
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: result.decision === 'deny' ? 'deny' : 'ask',
      permissionDecisionReason: result.reason || '',
    },
  }
}

function evaluateShellCommand(cmd, { powershell, startDir, resolveBranch }) {
  const segments = splitCommandSegments(cmd, { powershell })
  let forceAskReason = null
  const tracker = createDirTracker(startDir)
  const switchedTo = new Map()

  // パイプ経由リモートスクリプト実行のブロック/確認
  if (
    /\b(?:curl|wget|invoke-webrequest|iwr|irm)\b[^|]*\|\s*(?:sh|bash|pwsh|powershell|iex|invoke-expression)\b/i.test(
      cmd
    )
  ) {
    forceAskReason =
      'リモートスクリプトのパイプ直接実行が検出されたため人間の明示承認が必要です。'
  }

  for (const seg of segments) {
    const tokens = tokenizeSegment(seg)
    if (tokens.length === 0) continue
    const leave = tracker.enter(seg)
    const prefixed = stripCommandPrefix(tokens)
    const { command } = prefixed
    const shellDir = tracker.dir
    const git = parseGitCommand(prefixed, shellDir)
    tracker.apply(command)
    leave()

    // Hard deny checks
    if (
      (command[0] === 'gh' && command[1] === 'pr' && command[2] === 'merge') ||
      /\/pulls\/\d+\/merge\b/i.test(seg)
    ) {
      return {
        decision: 'deny',
        reason:
          'PRの自己マージ（gh pr merge / APIマージ）は組織ハーネスにより禁止されています。マージは人間（法的最終責任者・外部実務担当）が行います。',
      }
    }

    // 検査つきの専用コマンド（ops_github.mjs）を通らない抜け道をふさぐ
    if (command[0] === 'gh' && UNCHECKED_GH_COMMANDS.has(`${command[1]} ${command[2]}`)) {
      return { decision: 'deny', reason: USE_OPS_CLI_REASON }
    }
    if (command[0] === 'gh' && command[1] === 'api' && /\/ccr\/(?:ready_for_review|auto_merge)\b/.test(seg)) {
      return { decision: 'deny', reason: USE_OPS_CLI_REASON }
    }

    if (git) {
      const pushKind = git.subcommand === 'push' ? classifyGitPush(git.args) : null
      if (pushKind === 'protected') {
        return { decision: 'deny', reason: PROTECTED_PUSH_REASON }
      }

      if (git.subcommand === 'commit' || pushKind === 'current-branch') {
        // 同じコマンド内で main / dev へ切り替えている場合も、切り替え後のブランチとして扱う
        const branch = git.dir ? switchedTo.get(git.dir) || resolveBranch(git.dir) : ''
        if (branch === 'main' || branch === 'dev') {
          return {
            decision: 'deny',
            reason: pushKind
              ? PROTECTED_PUSH_REASON
              : `保護ブランチ "${branch}" 上での直接 git commit は禁止されています。origin/dev から作業ブランチを切ってください。`,
          }
        }
        if (!branch && !forceAskReason) {
          forceAskReason =
            'git commit / push の対象フォルダまたはブランチを特定できないため人間の明示承認が必要です。フォルダを変数ではなく実際のパスで指定すると、自動で判定できます。'
        }
      }
      const switchTarget = readSwitchTarget(git)
      if (switchTarget === 'main' || switchTarget === 'dev') switchedTo.set(git.dir, switchTarget)
      // 別ブランチへ移ったら記録を消すだけにし、実際のブランチで判定する（切り替え失敗時に素通りさせない）
      else if (switchTarget) switchedTo.delete(git.dir)

      // Mandatory force_ask checks
      if (!forceAskReason && targetsMainMergeOrRebase(git)) {
        forceAskReason =
          'main / origin/main を対象とする git merge / rebase は事前相談・承認境界（Tier 2）のため人間の明示承認が必要です。'
      }
    }

    if (!forceAskReason && targetsMainPullRequest(command)) {
      forceAskReason =
        'main 宛て Pull Request の作成は本番公開境界（Tier 2）のため人間の明示承認が必要です。'
    }

    if (!forceAskReason && tokens.includes('--allow-exception')) {
      forceAskReason =
        '--allow-exception 例外フラグの使用には人間の明示承認が必要です。'
    }

    if (!forceAskReason && isShellProtectedFileMutation(seg, command, git, shellDir)) {
      forceAskReason =
        '保護対象ファイル（憲法・ハーネス・CI・セキュリティ/法務境界）を変更するシェル操作のため人間の明示承認が必要です。'
    }

    if (!forceAskReason && isDangerousRmOrRemoveItem(command)) {
      forceAskReason =
        '保護対象外パスへの再帰強制削除コマンドのため人間の明示承認が必要です。'
    }
  }

  if (forceAskReason) {
    return {
      decision: 'ask',
      reason: forceAskReason,
    }
  }
  return { decision: 'allow' }
}

const UNCHECKED_GH_COMMANDS = new Set([
  'pr create',
  'pr ready',
  'issue create',
  'issue comment',
  'issue edit',
])
const USE_OPS_CLI_REASON =
  'この操作は、CI・PR本文・ラベル・依頼の題名の検査を通りません。node scripts/ops_github.mjs（create-pr / ready-pr / create-issue / comment-issue / update-issue）を使ってください。'
const THIS_REPO = 'gamecreateteam'

/** GitHub の外部連携ツール（MCP）からの、マージ・直接書き込み・検査を通らない PR / Issue 操作を止める */
function evaluateConnectorTool(toolName, input) {
  if (!toolName.startsWith('mcp__')) return null
  const action = toolName.split('__').pop()
  if (action === 'merge_pull_request' || action === 'set_auto_merge') {
    return {
      decision: 'deny',
      reason: 'PRのマージは人間が行います。外部連携ツールからの自己マージ・自動マージは禁止されています。',
    }
  }
  if (String(input.repo || '').toLowerCase() !== THIS_REPO) return null
  if (/^(?:push_files|create_or_update_file|delete_file)$/.test(action)) {
    return {
      decision: 'deny',
      reason: 'GitHub へ直接書き込むと、ローカルの検査とブランチの保護を通りません。作業ブランチでコミットして Push してください。',
    }
  }
  if (/^(?:create_pull_request|update_pull_request|add_issue_comment|update_issue_comment|issue_write)$/.test(action)) {
    return { decision: 'deny', reason: USE_OPS_CLI_REASON }
  }
  return null
}

const WEEKLY_SCOPE_REASON =
  '週次の振り返りでは実行できません（L-43）。サイト本体（src/・public/）、測定（docs/experiments/・PC の画面操作）、記事の執筆（docs/promotions/ の番号つきファイル）は日次の仕事です。Issue にして引き継ぐか、週次とは別のセッションで行ってください。'

export function isDailyWorkFile(file) {
  return /^(?:(?:src|public|docs\/experiments)\/|docs\/promotions\/\d)/.test(
    String(file).replace(/\\/g, '/')
  )
}

/**
 * セッションの最初の依頼が週次の振り返りか。会話の途中に週次の話が出ただけのセッションは含めない。
 */
export function isWeeklyRetroTranscript(text = '') {
  for (const line of String(text).split('\n')) {
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (entry?.type !== 'user' || entry.isSidechain) continue
    const content = entry.message?.content
    const first = Array.isArray(content)
      ? content.map((part) => part?.text || '').join('\n')
      : String(content || '')
    if (!first.trim()) continue
    return /<scheduled-task name="autogrowth-weekly-retro"|<command-name>\/?audit-and-evolve\b/.test(first)
  }
  return false
}

/** 週次のセッションでは、日次の仕事（サイト・測定・記事）を実行できないようにする（L-43） */
function evaluateWeeklyScope(payload, { repoRoot, isWeeklySession, listChangedFiles }) {
  const toolName = String(payload?.tool_name || '')
  const input = payload?.tool_input || {}
  const denied = { decision: 'deny', reason: WEEKLY_SCOPE_REASON }
  if (toolName === 'mcp__computer-use__request_access') return isWeeklySession() ? denied : null
  if (FILE_WRITE_TOOLS.has(toolName)) {
    const target = input.file_path || input.notebook_path || ''
    const rel = path.relative(repoRoot || payload?.cwd || '', target)
    return isDailyWorkFile(rel) && isWeeklySession() ? denied : null
  }
  if (!SHELL_TOOLS.has(toolName)) return null
  const publishes = /\bgit\b[^\n;&|]*\s(?:commit|push)\b|\bcreate-pr\b/.test(String(input.command || ''))
  return publishes && isWeeklySession() && listChangedFiles(payload?.cwd || repoRoot).some(isDailyWorkFile)
    ? denied
    : null
}

/**
 * @param resolveBranch フォルダを受け取り、そこで現在チェックアウトされているブランチ名を返す（不明なら空文字）
 */
export function evaluatePreToolGuard(payload, options = {}) {
  const connector = evaluateConnectorTool(String(payload?.tool_name || ''), payload?.tool_input || {})
  if (connector) return connector
  const base = evaluateBaseGuard(payload, options)
  if (base.decision === 'deny') return base
  const { repoRoot = '', isWeeklySession = () => false, listChangedFiles = () => [] } = options
  return evaluateWeeklyScope(payload, { repoRoot, isWeeklySession, listChangedFiles }) || base
}

function evaluateBaseGuard(
  payload,
  { currentBranch = '', repoRoot = '', resolveBranch = () => currentBranch } = {}
) {
  const toolName = String(payload?.tool_name || '')
  const input = payload?.tool_input || {}

  if (FILE_WRITE_TOOLS.has(toolName)) {
    const targetPath = input.file_path || input.notebook_path || ''
    if (isProtectedFilePath(targetPath)) {
      return {
        decision: 'ask',
        reason: `保護対象ファイル（憲法・ハーネス・CI・セキュリティ/法務境界）への変更のため人間の明示承認が必要です: ${targetPath}`,
      }
    }
    return { decision: 'allow' }
  }

  if (SHELL_TOOLS.has(toolName)) {
    const cmd = String(input.command || '')
    if (!cmd.trim()) return { decision: 'allow' }

    const options = {
      powershell: toolName === 'PowerShell',
      startDir: payload?.cwd || repoRoot || null,
      resolveBranch,
    }
    // ヒアドキュメントの本文を含む読み方と除いた読み方の両方で判定し、厳しいほうを採る
    const results = [...new Set([cmd, stripHeredocBodies(cmd)])].map((c) => evaluateShellCommand(c, options))
    return (
      results.find((res) => res.decision === 'deny') ||
      results.find((res) => res.decision === 'ask') || { decision: 'allow' }
    )
  }

  return { decision: 'allow' }
}

function readCurrentBranch(dir) {
  const res = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: dir,
    encoding: 'utf-8',
  })
  return res.status === 0 ? (res.stdout || '').trim() : ''
}

/** まだコミットしていない変更と、このブランチで dev に足した変更の両方 */
function readChangedFiles(dir) {
  const git = (...args) => {
    const res = spawnSync('git', args, { cwd: dir, encoding: 'utf-8' })
    return res.status === 0 ? (res.stdout || '').split('\n').filter(Boolean) : []
  }
  return [
    ...git('status', '--porcelain', '-uall').map((line) => line.slice(3).replace(/^.* -> /, '')),
    ...git('diff', '--name-only', 'origin/dev...HEAD'),
  ]
}

function readTranscriptHead(file, maxBytes = 512 * 1024) {
  if (!file || !fs.existsSync(file)) return ''
  const fd = fs.openSync(file, 'r')
  try {
    const buffer = Buffer.alloc(maxBytes)
    return buffer.toString('utf-8', 0, fs.readSync(fd, buffer, 0, maxBytes, 0))
  } finally {
    fs.closeSync(fd)
  }
}

function toRealPath(p) {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}

function isDirectExecution() {
  if (!process.argv[1]) return false
  const selfPath = toRealPath(fileURLToPath(import.meta.url))
  // ジャンクションやシンボリックリンク経由で起動されても、無出力で素通りしないよう実体のパスで比べる
  const entryPath = toRealPath(process.argv[1])
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath
}

if (isDirectExecution()) {
  try {
    const raw = fs.readFileSync(0, 'utf-8')
    const payload = JSON.parse(raw)
    const defaultRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../..'
    )
    const repoRoot = process.env.CLAUDE_PROJECT_DIR || payload.cwd || defaultRoot
    const output = toClaudeHookOutput(
      evaluatePreToolGuard(payload, {
        repoRoot,
        resolveBranch: readCurrentBranch,
        isWeeklySession: () => isWeeklyRetroTranscript(readTranscriptHead(payload.transcript_path)),
        listChangedFiles: readChangedFiles,
      })
    )
    if (output) console.log(JSON.stringify(output))
  } catch (err) {
    console.log(
      JSON.stringify(
        toClaudeHookOutput({
          decision: 'ask',
          reason: `PreToolUse hook failed closed: ${err instanceof Error ? err.message : String(err)}`,
        })
      )
    )
  }
}
