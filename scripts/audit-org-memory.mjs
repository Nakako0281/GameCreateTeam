#!/usr/bin/env node
/**
 * 組織永続メモリ・ツール台帳整合性・信頼境界・LLM料金データ 機械監査
 *
 * デフォルト実行では決定的チェック（構造・整合・信頼境界・セキュリティ境界）のみをエラーとし、
 * 時刻依存チェック（PRICING_LAST_VERIFIED 14日鮮度・priceEffectiveUntil 期限切れ）は
 * `--time-sensitive` 指定時（日次監査および src/data/llm-pricing.ts 変更PR）のみ失敗させる。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { INSTRUCTION_MAX_BYTES, PRE_APPROVAL_SCOPE } from './hooks/limits.mjs'
import {
  OWNER,
  REPO,
  TRUSTED_AUTHOR_ASSOCIATIONS,
  classifyAuthorTrust,
  classifyPullRequestTrust,
  classifyStatusIssues,
} from './ops_github.mjs'
import { findUnqualifiedZeroSendClaims } from './audit-seo-adsense.mjs'
import { SNAPSHOT_FILE, auditGscSnapshots, findUncoveredPages } from './gsc-report.mjs'

const MAX_PRICING_AGE_DAYS = 14
const TRANSITION_WARN_DAYS = 7
const REQUIRED_PROVIDERS = ['OpenAI', 'Anthropic', 'Google', 'DeepSeek']
const RETIRED_MODEL_IDS = new Set([
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4.1',
  'gpt-4.1-nano',
  'claude-3-5-haiku',
  'claude-3-5-sonnet',
  'claude-sonnet-4',
  'claude-opus-4',
  'gemini-2-5-pro',
  'gemini-2-5-flash',
  'gemini-2-5-flash-lite',
  'deepseek-chat',
  'deepseek-reasoner',
])

const REQUIRED_MEMORY_FILES = [
  'AGENTS.md',
  'CLAUDE.md',
  '.claude/rules/OPERATIONS.md',
  '.claude/settings.json',
  'docs/STATE.md',
  'docs/POSTMORTEM_AND_LESSONS.md',
  'docs/METRICS_LOG.md',
  'docs/LEGAL_AND_COMPLIANCE_CHECKLIST.md',
  'docs/TOOLS_ROADMAP.md',
  'docs/ADR/ADR-001-business-strategy.md',
  'docs/ADR/ADR-002-tech-security-architecture.md',
  'docs/ADR/ADR-005-governance-escalation-and-roles.md',
  'docs/ADR/ADR-006-runtime-migration-to-claude-code.md',
]

export const RULE_LINE_BUDGET = 90

export const REQUIRED_HOOK_SCRIPTS = {
  SessionStart: 'scripts/hooks/session-start.mjs',
  PreToolUse: 'scripts/hooks/pre-tool-guard.mjs',
}
export const REQUIRED_GUARDED_TOOLS = ['Bash', 'PowerShell', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']
/** 外部連携ツールからのマージ・直接書き込みと、週次での PC 操作（L-44） */
export const REQUIRED_GUARDED_CONNECTOR_TOOLS = [
  'mcp__github__merge_pull_request',
  'mcp__ccd_pr__set_auto_merge',
  'mcp__github__push_files',
  'mcp__github__create_or_update_file',
  'mcp__github__create_pull_request',
  'mcp__github__update_pull_request',
  'mcp__github__issue_write',
  'mcp__github__add_issue_comment',
  'mcp__computer-use__request_access',
]

/**
 * Claude Code ハーネス設定（.claude/settings.json）の検査。
 * 必須フックの配線・ガード対象ツールの網羅・参照スクリプトの実在を確認する。
 */
export function auditClaudeHarnessSettings(root = process.cwd()) {
  const errors = []
  const rel = '.claude/settings.json'
  const full = path.join(root, rel)
  if (!fs.existsSync(full)) return [`[Harness] Missing ${rel}`]
  let cfg
  try {
    cfg = JSON.parse(fs.readFileSync(full, 'utf-8'))
  } catch (err) {
    return [`[Harness] Invalid JSON in ${rel}: ${err instanceof Error ? err.message : String(err)}`]
  }
  const hooks = cfg?.hooks
  if (!hooks || typeof hooks !== 'object') return [`[Harness] ${rel} defines no hooks`]
  if (cfg.disableAllHooks === true) errors.push(`[Harness] ${rel} must not set disableAllHooks`)

  for (const [event, script] of Object.entries(REQUIRED_HOOK_SCRIPTS)) {
    const groups = (Array.isArray(hooks[event]) ? hooks[event] : []).filter((g) =>
      (g?.hooks || []).some((h) => String(h?.command || '').includes(script))
    )
    if (groups.length === 0) {
      errors.push(`[Harness] ${rel} ${event} must run ${script}`)
      continue
    }
    if (event === 'PreToolUse') {
      const covered = new Set(groups.flatMap((g) => String(g.matcher || '').split('|')))
      for (const tool of REQUIRED_GUARDED_TOOLS) {
        if (!covered.has(tool)) errors.push(`[Harness] ${rel} PreToolUse matcher must include ${tool}`)
      }
      for (const tool of REQUIRED_GUARDED_CONNECTOR_TOOLS) {
        if (!groups.some((g) => new RegExp(`^(?:${g.matcher || ''})$`).test(tool)))
          errors.push(`[Harness] ${rel} PreToolUse matcher must cover ${tool}`)
      }
    }
  }

  for (const groups of Object.values(hooks)) {
    for (const g of Array.isArray(groups) ? groups : []) {
      for (const h of g?.hooks || []) {
        for (const ref of String(h?.command || '').match(/scripts\/[^\s"']+\.(?:mjs|js|sh|ps1)/g) || []) {
          if (!fs.existsSync(path.join(root, ref))) {
            errors.push(`[Harness] Hook command references missing script: ${ref}`)
          }
        }
      }
    }
  }
  return errors
}

export function auditAlwaysOnRuleBudget(
  root = process.cwd(),
  budget = RULE_LINE_BUDGET
) {
  const budgetWarnings = []
  for (const rel of ['AGENTS.md', 'CLAUDE.md', '.claude/rules/OPERATIONS.md']) {
    const full = path.join(root, rel)
    if (!fs.existsSync(full)) continue
    const lineCount = fs.readFileSync(full, 'utf-8').split(/\r?\n/).length
    if (lineCount > budget) {
      budgetWarnings.push(
        `[RuleBudget Warning] ${rel} has ${lineCount} lines (> ${budget} line target). Move details to docs/ADR/ or skills.`
      )
    }
  }
  return budgetWarnings
}

function walkTextFiles(dir, extRe, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkTextFiles(full, extRe, out)
    } else if (extRe.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const TOOL_SYNC_TARGETS = [
  'README.md',
  'docs/STATE.md',
  'docs/TOOLS_ROADMAP.md',
  'tests/e2e/site.spec.ts',
  'tests/e2e/ads-leakage.spec.ts',
]

const LIVE_ONLY_TOOL_TARGETS = [
  'README.md',
  'tests/e2e/site.spec.ts',
  'tests/e2e/ads-leakage.spec.ts',
]

export function auditPublishedToolSync(root = process.cwd()) {
  const errors = []
  const toolsPath = path.join(root, 'src', 'data', 'tools.ts')
  if (!fs.existsSync(toolsPath)) {
    return ['[Registry] Missing src/data/tools.ts']
  }

  const toolsTs = fs.readFileSync(toolsPath, 'utf-8')
  const toolBlocks = toolsTs.match(/\{[\s\S]*?slug:\s*'[^']+'[\s\S]*?\}/g) || []
  const publishedSlugs = []
  const plannedSlugs = []

  for (const block of toolBlocks) {
    const slugMatch = block.match(/slug:\s*'([^']+)'/)
    const statusMatch = block.match(/status:\s*'([^']+)'/)
    if (!slugMatch || !statusMatch) continue
    if (statusMatch[1] === 'published') publishedSlugs.push(slugMatch[1])
    else if (statusMatch[1] === 'planned') plannedSlugs.push(slugMatch[1])
  }

  const fileContents = new Map()
  for (const rel of TOOL_SYNC_TARGETS) {
    const full = path.join(root, rel)
    if (!fs.existsSync(full)) {
      errors.push(`[ToolSync] Missing sync target file: ${rel}`)
      continue
    }
    fileContents.set(rel, fs.readFileSync(full, 'utf-8'))
  }

  for (const slug of publishedSlugs) {
    const needle = `/tools/${slug}/`
    for (const rel of TOOL_SYNC_TARGETS) {
      const content = fileContents.get(rel)
      if (content !== undefined && !content.includes(needle)) {
        errors.push(
          `[ToolSync] Published tool "${needle}" is missing from ${rel}`
        )
      }
    }
  }

  for (const slug of plannedSlugs) {
    const needle = `/tools/${slug}/`
    const activePage = path.join(root, 'src', 'pages', 'tools', `${slug}.astro`)
    if (fs.existsSync(activePage)) {
      errors.push(
        `[ToolSync] Planned (unpublished) tool "${slug}" must not have active route src/pages/tools/${slug}.astro`
      )
    }
    for (const rel of LIVE_ONLY_TOOL_TARGETS) {
      const content = fileContents.get(rel)
      if (content !== undefined && content.includes(needle)) {
        errors.push(
          `[ToolSync] Planned (unpublished) tool "${needle}" must not appear in ${rel}`
        )
      }
    }
  }

  return errors
}

// 旧ブランド・旧役割呼称に加え、Gemini/Antigravity 時代の旧エージェント名（`05_devils_advocate_critic` 形式）と
// 旧設定パス（`.agents/`）を検出する（L-26 移行後の取り残し防止）。現行名は `.claude/agents/<kebab-case>.md`。
const LEGACY_BRAND_OR_ROLE_RE =
  /\b(?:LocalBox|TabChest|OTEMOTO)\b|temoto-box\.com|\bTEMOTO\b|従業員兼最終責任者|\b0[1-6]_[a-z]+(?:_[a-z]+)+\b|(?<![\w-])\.agents\//

export function auditBrandAndRoleTerminology(root = process.cwd()) {
  const errors = []
  const candidateFiles = []

  for (const rel of [
    'README.md',
    'AGENTS.md',
    'docs/STATE.md',
    'docs/TOOLS_ROADMAP.md',
    'docs/HUMAN_OPERATIONS_GUIDE.md',
    'docs/LEGAL_AND_COMPLIANCE_CHECKLIST.md',
  ]) {
    const full = path.join(root, rel)
    if (fs.existsSync(full)) candidateFiles.push(full)
  }

  for (const f of walkTextFiles(
    path.join(root, 'src'),
    /\.(?:astro|ts|tsx)$/i
  )) {
    const rel = path.relative(root, f).replace(/\\/g, '/')
    if (rel.includes('__tests__/') || /\.test\.[tj]sx?$/.test(rel)) continue
    candidateFiles.push(f)
  }
  candidateFiles.push(
    ...walkTextFiles(path.join(root, '.claude'), /\.md$/i),
    ...walkTextFiles(path.join(root, 'docs', 'promotions'), /\.md$/i)
  )

  for (const full of candidateFiles) {
    const rel = path.relative(root, full).replace(/\\/g, '/')
    const text = fs.readFileSync(full, 'utf-8')
    const hit = text.match(LEGACY_BRAND_OR_ROLE_RE)
    if (hit) {
      errors.push(
        `[Terminology] ${rel} contains deprecated brand/role term "${hit[0]}"`
      )
    }
  }

  return errors
}

/**
 * STATE.md は「今も有効なこと」だけを書く場所。日ごとの記録が積もると、道具の出力上限で途中までしか読めず、
 * 古い決定と新しい決定が並んで残る（2026-12-28 に 48KB・L-42）。
 */
export const STATE_MAX_BYTES = 16 * 1024

export function auditStateSize(root = process.cwd()) {
  const full = path.join(root, 'docs/STATE.md')
  if (!fs.existsSync(full)) return []
  const bytes = Buffer.byteLength(fs.readFileSync(full, 'utf-8').replace(/\r\n/g, '\n'))
  if (bytes <= STATE_MAX_BYTES) return []
  return [
    `[StateSize] docs/STATE.md is ${bytes} bytes (max ${STATE_MAX_BYTES}). 今も有効なことだけを残し、日ごとの記録は PR と Git の履歴に任せてください（L-42）`,
  ]
}

/** 指示の文章は増えるほど一つひとつが薄まるので、合計に上限を置く。増やすには、どこかを削る必要がある（L-44） */
export function auditInstructionSize(root = process.cwd(), maxBytes = INSTRUCTION_MAX_BYTES) {
  const files = ['CLAUDE.md', 'AGENTS.md']
    .map((rel) => path.join(root, rel))
    .filter((full) => fs.existsSync(full))
    .concat(['rules', 'skills', 'agents'].flatMap((dir) => walkTextFiles(path.join(root, '.claude', dir), /\.md$/i)))
  const total = files.reduce(
    (sum, full) => sum + Buffer.byteLength(fs.readFileSync(full, 'utf-8').replace(/\r\n/g, '\n')),
    0
  )
  if (total <= maxBytes) return []
  return [
    `[InstructionSize] AI への指示が合計 ${total} bytes（上限 ${maxBytes}）。守らせたいことは文章ではなく hooks / CLI / CI / テストで止め、代わりに不要になった文を削ってください（L-44）`,
  ]
}

/** 合格前に増やさないと決めたツール・ページ・英語版を、決まりの文ではなくファイルの数で止める（L-44） */
export function auditPreApprovalScope(root = process.cwd(), scope = PRE_APPROVAL_SCOPE) {
  const pagesDir = path.join(root, 'src/pages')
  const pages = walkTextFiles(pagesDir, /\.(?:astro|md|mdx|html)$/i)
    .map((full) => path.relative(pagesDir, full).replace(/\\/g, '/'))
    .filter((rel) => !rel.split('/').some((part) => part.startsWith('_')))
  const tools = pages.filter((rel) => rel.startsWith('tools/'))
  const errors = []
  if (tools.length > scope.tools)
    errors.push(`[Scope] 公開ツールが ${tools.length} 本（合格前の上限 ${scope.tools}）。新しいツールは再申請のあとで判断します`)
  if (pages.length > scope.pages)
    errors.push(`[Scope] 公開ページが ${pages.length} 枚（合格前の上限 ${scope.pages}）。ページの量産はしない決まりです`)
  for (const dir of scope.forbiddenPageDirs)
    if (pages.some((rel) => rel.startsWith(`${dir}/`))) errors.push(`[Scope] src/pages/${dir}/ は合格のあとで作ります`)
  return errors
}

export function auditAutoIssueWorkflows(root = process.cwd()) {
  const errors = []
  const wfDir = path.join(root, '.github', 'workflows')
  if (!fs.existsSync(wfDir)) return errors

  const wfFiles = fs
    .readdirSync(wfDir)
    .filter((f) => /\.(?:yml|yaml)$/i.test(f))
    .sort()

  for (const fileName of wfFiles) {
    const rel = `.github/workflows/${fileName}`
    const wfText = fs.readFileSync(path.join(wfDir, fileName), 'utf-8')
    if (!wfText.includes('issues.create')) continue

    if (!wfText.includes('author_association')) {
      errors.push(
        `[TrustBoundary] ${rel} calls issues.create without verifying author_association`
      )
    }

    const createCallRe = /issues\.create\s*\(\s*\{/g
    let match
    let callIndex = 0
    while ((match = createCallRe.exec(wfText)) !== null) {
      callIndex += 1
      const braceStart = wfText.indexOf('{', match.index)
      let depth = 0
      let endIdx = wfText.length
      for (let i = braceStart; i < wfText.length; i++) {
        if (wfText[i] === '{') depth += 1
        else if (wfText[i] === '}') {
          depth -= 1
          if (depth === 0) {
            endIdx = i + 1
            break
          }
        }
      }
      const callBlock = wfText.slice(braceStart, endIdx)
      if (!/['"]found-by:ai-automation['"]/.test(callBlock)) {
        errors.push(
          `[AutonomyKPI] ${rel} issues.create call #${callIndex} missing 'found-by:ai-automation' label`
        )
      }
    }

    if (callIndex === 0 && !/['"]found-by:ai-automation['"]/.test(wfText)) {
      errors.push(
        `[AutonomyKPI] ${rel} calls issues.create without 'found-by:ai-automation' label`
      )
    }
  }

  return errors
}

const POSTMORTEM_ROW_RE = /^\|\s*\*\*(L-\d+)\*\*\s*\|/
const POSTMORTEM_TIER_RE =
  /\[Tier\s+(?:A:\s*Code\/Test|B:\s*Harness\/CLI|C:\s*Principle)\]/
const POSTMORTEM_EVIDENCE_PATH_RE =
  /(?:scripts\/|src\/|tests\/|\.claude\/|\.github\/|docs\/ADR\/|public\/|astro\.config\.mjs)/

export function auditPostmortemClassification(
  postmortemText = '',
  sourceLabel = 'docs/POSTMORTEM_AND_LESSONS.md'
) {
  const errors = []
  const lines = String(postmortemText || '').split(/\r?\n/)
  const seenIds = new Set()
  let rowCount = 0

  for (const line of lines) {
    const m = line.match(POSTMORTEM_ROW_RE)
    if (!m) continue
    rowCount += 1
    const id = m[1]
    // 並行する作業ブランチが同じ番号を採番すると、参照先の教訓が特定できなくなる（L-31）
    if (seenIds.has(id)) {
      errors.push(
        `[Postmortem] ${sourceLabel} (${id}) is used by more than one lesson; renumber the newer one`
      )
    }
    seenIds.add(id)
    if (!POSTMORTEM_TIER_RE.test(line)) {
      errors.push(
        `[Postmortem] ${sourceLabel} (${id}) missing Resolution Tier tag ([Tier A: Code/Test] | [Tier B: Harness/CLI] | [Tier C: Principle])`
      )
    }
    // L-41 以降は、言葉だけの対策で終わらせない（L-44）
    if (Number(id.replace(/\D/g, '')) >= 41) {
      if (/\[Tier C/.test(line) && !/システムで止められない理由[:：]\s*\S/.test(line)) {
        errors.push(
          `[Postmortem] ${sourceLabel} (${id}) は文章だけの対策です。hooks / CLI / CI で止められないかを先に検討し、できない場合だけ「システムで止められない理由: …」を書いてください`
        )
      }
      if (/\[Tier [AB]/.test(line) && !/tests\/|__tests__\//.test(line)) {
        errors.push(`[Postmortem] ${sourceLabel} (${id}) の仕組みに、動くことを確かめるテストのパスがありません`)
      }
    }
    if (!POSTMORTEM_EVIDENCE_PATH_RE.test(line)) {
      errors.push(
        `[Postmortem] ${sourceLabel} (${id}) missing concrete repository artifact path (scripts/, src/, tests/, .claude/, .github/, or docs/ADR/)`
      )
    }
  }

  if (rowCount === 0) {
    errors.push(`[Postmortem] ${sourceLabel} contains no L-XX lesson rows`)
  }

  return errors
}

const INTERNAL_PII_BENCHMARK_CLAIM_RE =
  /(?:115件コーパス実測|115件の(?:実務)?コーパス[^\n]*98\.9%|Recall\s*98\.9%|98\.9%\s*\/\s*Precision\s*100|Recall\s*99\.2%)/i

function collectFilesRecursive(dir, extFilter) {
  const results = []
  if (!fs.existsSync(dir)) return results
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, extFilter))
    } else if (entry.isFile() && extFilter(entry.name)) {
      results.push(full)
    }
  }
  return results
}

export function auditPiiHoldoutAndPublicClaims(root = process.cwd()) {
  const errors = []

  const holdoutCorpusPath = path.join(
    root,
    'src',
    'lib',
    'tools',
    '__tests__',
    'fixtures',
    'pii-holdout-corpus.json'
  )
  const holdoutTestPath = path.join(
    root,
    'src',
    'lib',
    'tools',
    '__tests__',
    'pii-holdout.test.ts'
  )
  if (!fs.existsSync(holdoutCorpusPath)) {
    errors.push(
      '[PiiHoldout] Missing independent blind holdout corpus: src/lib/tools/__tests__/fixtures/pii-holdout-corpus.json'
    )
  }
  if (!fs.existsSync(holdoutTestPath)) {
    errors.push(
      '[PiiHoldout] Missing independent blind holdout test: src/lib/tools/__tests__/pii-holdout.test.ts'
    )
  }

  const scanTargets = [
    ...collectFilesRecursive(path.join(root, 'src', 'pages'), (n) =>
      n.endsWith('.astro')
    ),
    ...collectFilesRecursive(
      path.join(root, 'src', 'components'),
      (n) => n.endsWith('.ts') || n.endsWith('.tsx')
    ),
    ...collectFilesRecursive(path.join(root, 'src', 'data'), (n) =>
      n.endsWith('.ts')
    ),
    ...collectFilesRecursive(path.join(root, 'docs', 'promotions'), (n) =>
      n.endsWith('.md')
    ),
  ]
  const readmePath = path.join(root, 'README.md')
  if (fs.existsSync(readmePath)) {
    scanTargets.push(readmePath)
  }

  for (const fullPath of scanTargets) {
    const rel = path.relative(root, fullPath)
    const content = fs.readFileSync(fullPath, 'utf-8')
    const hit = content.match(INTERNAL_PII_BENCHMARK_CLAIM_RE)
    if (hit) {
      errors.push(
        `[PiiHoldout] ${rel} cites internal PII benchmark score as a public quality claim ("${hit[0]}"). Remove internal benchmark claims and cite only independent blind holdout results (Issue #95 / L-22).`
      )
    }
  }

  return errors
}

function extractTopLevelArrayObjects(sourceText, marker) {
  const markerIdx = sourceText.indexOf(marker)
  if (markerIdx < 0) return []
  const eqIdx = sourceText.indexOf('=', markerIdx)
  if (eqIdx < 0) return []
  const bracketStart = sourceText.indexOf('[', eqIdx)
  if (bracketStart < 0) return []

  const blocks = []
  let depth = 0
  let objStart = -1
  let inSingle = false
  let inDouble = false
  let escaped = false

  for (let i = bracketStart; i < sourceText.length; i++) {
    const ch = sourceText[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle
      continue
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble
      continue
    }
    if (inSingle || inDouble) continue

    if (ch === ']' && depth === 0) {
      break
    }
    if (ch === '{') {
      if (depth === 0) objStart = i
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0 && objStart >= 0) {
        blocks.push(sourceText.slice(objStart, i + 1))
        objStart = -1
      }
    }
  }
  return blocks
}

function isValidIsoDateString(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
  const parsed = new Date(`${dateStr}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return false
  return parsed.toISOString().slice(0, 10) === dateStr
}

export function runOrgMemoryAudit({
  root = process.cwd(),
  docsOnly = false,
  timeSensitive = false,
  forceTimeSensitivePricing = false,
  now = new Date(),
} = {}) {
  const errors = []
  const warnings = []

  const nowDate = now instanceof Date ? now : new Date(now)
  const nowMs = nowDate.getTime()
  if (Number.isNaN(nowMs)) {
    throw new Error(`Invalid now argument: ${String(now)}`)
  }

  for (const rel of REQUIRED_MEMORY_FILES) {
    const full = path.join(root, rel)
    if (!fs.existsSync(full)) {
      errors.push(`[OrgMemory] Missing required governance/memory file: ${rel}`)
    }
  }

  // Search Console スナップショットの構造と週次表との一致（L-35）
  const readOrNull = (rel) => {
    const full = path.join(root, rel)
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf-8') : null
  }
  const snapshotText = readOrNull(SNAPSHOT_FILE)
  const gscErrors = auditGscSnapshots({
    snapshotText,
    metricsText: readOrNull('docs/METRICS_LOG.md') ?? '',
  })
  errors.push(...gscErrors)
  if (gscErrors.length === 0) {
    warnings.push(...findUncoveredPages(snapshotText, readOrNull('src/data/tools.ts') ?? ''))
  }

  // 常時読み込みルールのコンテキスト予算ソフト警告（Issue #56）
  warnings.push(...auditAlwaysOnRuleBudget(root))

  // ハーネス設定 (.claude/settings.json) とフックスクリプトの実在・JSON妥当性チェック
  errors.push(...auditClaudeHarnessSettings(root))

  // 信頼境界＆プロンプトインジェクション対策ガード（L-12）
  const templateDir = path.join(root, '.github', 'ISSUE_TEMPLATE')
  if (!fs.existsSync(templateDir)) {
    errors.push('[TrustBoundary] Missing .github/ISSUE_TEMPLATE directory')
  } else {
    const templateFiles = fs
      .readdirSync(templateDir)
      .filter((f) => /\.(md|ya?ml)$/i.test(f))
    if (templateFiles.length === 0) {
      errors.push('[TrustBoundary] No templates found in .github/ISSUE_TEMPLATE')
    }
    const PRIVILEGED_LABEL_RE =
      /(?:owner:(?:ai|human)|status:ready|priority:p[012])/i
    const INTERNAL_TEMPLATE_TERM_RE =
      /(?:マネタイズ|AdSense|収益目標|収益|KPI|従業員兼最終責任者|AutoGrowth Studio)/i

    for (const fileName of templateFiles) {
      const content = fs.readFileSync(path.join(templateDir, fileName), 'utf-8')
      const privMatch = content.match(PRIVILEGED_LABEL_RE)
      if (privMatch) {
        errors.push(
          `[TrustBoundary] .github/ISSUE_TEMPLATE/${fileName} contains privileged label "${privMatch[0]}"`
        )
      }
      const termMatch = content.match(INTERNAL_TEMPLATE_TERM_RE)
      if (termMatch) {
        errors.push(
          `[PublicBoundary] .github/ISSUE_TEMPLATE/${fileName} contains internal strategy term "${termMatch[0]}"`
        )
      }
    }
  }

  const userFeedbackTemplatePath = path.join(templateDir, 'user_feedback.md')
  if (!fs.existsSync(userFeedbackTemplatePath)) {
    errors.push(
      '[PublicBoundary] Missing .github/ISSUE_TEMPLATE/user_feedback.md for user inquiries'
    )
  } else {
    const feedbackTemplateText = fs.readFileSync(
      userFeedbackTemplatePath,
      'utf-8'
    )
    const labelsLineMatch = feedbackTemplateText.match(/^labels:\s*(.+)$/m)
    const labelsLine = labelsLineMatch ? labelsLineMatch[1] : ''
    if (
      !labelsLine.includes('type:feedback') ||
      !labelsLine.includes('status:needs-triage')
    ) {
      errors.push(
        '[TrustBoundary] .github/ISSUE_TEMPLATE/user_feedback.md must set labels: type:feedback and status:needs-triage'
      )
    }
  }

  // PRテンプレート存在・必須見出し・公開境界チェック（Issue #55 & L-11）
  const prTemplatePath = path.join(
    root,
    '.github',
    'pull_request_template.md'
  )
  if (!fs.existsSync(prTemplatePath)) {
    errors.push(
      '[PRTemplate] Missing .github/pull_request_template.md (Issue #55)'
    )
  } else {
    const prTemplateText = fs.readFileSync(prTemplatePath, 'utf-8')
    const prForbiddenHit = prTemplateText.match(
      /(?:マネタイズ|AdSense|収益目標|月\s*100\s*円|従業員兼最終責任者|AutoGrowth Studio)/i
    )
    if (prForbiddenHit) {
      errors.push(
        `[PublicBoundary] .github/pull_request_template.md contains internal strategy term "${prForbiddenHit[0]}"`
      )
    }
    for (const heading of [
      '## 概要',
      '## 変更と検証証跡',
      '## サブエージェント監査と自己受け入れ確認',
    ]) {
      if (!prTemplateText.includes(heading)) {
        errors.push(
          `[PRTemplate] .github/pull_request_template.md missing required heading "${heading}"`
        )
      }
    }
  }

  // ops_github.mjs 信頼境界ロジックの実動作検証（fail-closed）
  if (TRUSTED_AUTHOR_ASSOCIATIONS.has('CONTRIBUTOR')) {
    errors.push(
      '[TrustBoundary] TRUSTED_AUTHOR_ASSOCIATIONS must not include CONTRIBUTOR'
    )
  }
  if (
    classifyAuthorTrust({
      author_association: 'OWNER',
      user: { login: 'owner-user', type: 'User' },
    }) !== 'trusted'
  ) {
    errors.push('[TrustBoundary] OWNER should classify as trusted')
  }
  if (
    classifyAuthorTrust({
      author_association: 'CONTRIBUTOR',
      user: { login: 'contrib', type: 'User' },
    }) !== 'external' ||
    classifyAuthorTrust({
      author_association: 'NONE',
      user: { login: 'github-actions[bot]', type: 'User' },
    }) !== 'external'
  ) {
    errors.push(
      '[TrustBoundary] CONTRIBUTOR or spoofed bot user must classify as external'
    )
  }
  if (
    classifyAuthorTrust({
      author_association: 'NONE',
      user: { login: 'github-actions[bot]', type: 'Bot' },
    }) !== 'trusted'
  ) {
    errors.push(
      '[TrustBoundary] Official github-actions[bot] (Bot) should classify as trusted'
    )
  }
  if (
    classifyPullRequestTrust({
      author_association: 'OWNER',
      user: { login: 'owner-user', type: 'User' },
      head: { repo: { full_name: `fork-attacker/${REPO}` } },
    }) !== 'external' ||
    classifyPullRequestTrust({
      author_association: 'OWNER',
      user: { login: 'owner-user', type: 'User' },
      head: { repo: { full_name: `${OWNER}/${REPO}` } },
    }) !== 'trusted'
  ) {
    errors.push('[TrustBoundary] Fork PR trust boundary verification failed')
  }
  const probeStatus = classifyStatusIssues(
    [
      {
        number: 99999,
        author_association: 'NONE',
        user: { login: 'attacker', type: 'User' },
        labels: ['owner:ai', 'status:ready'],
        title: 'Injected task',
      },
    ],
    [],
    nowMs
  )
  if (probeStatus.aiOpen.length !== 0 || probeStatus.externalIssues.length !== 1) {
    errors.push(
      '[TrustBoundary] External issue with owner:ai label leaked into aiOpen'
    )
  }
  // 人間判断待ち（owner:ai + status:blocked-by-human）が人間の待ち行列から消える退行を防ぐ（L-24）
  const probeQueue = classifyStatusIssues(
    [
      {
        number: 99998,
        author_association: 'OWNER',
        user: { login: OWNER, type: 'User' },
        labels: ['owner:ai', 'status:blocked-by-human'],
        title: 'Decision waiting probe',
      },
    ],
    [],
    nowMs
  )
  if (
    !Array.isArray(probeQueue.humanActionQueue) ||
    probeQueue.humanActionQueue.length !== 1
  ) {
    errors.push(
      '[HumanQueue] owner:ai issue labeled status:blocked-by-human must appear in humanActionQueue (L-24)'
    )
  }

  // 廃止キー残存チェック
  for (const rel of [
    'AGENTS.md',
    'CLAUDE.md',
    '.claude/rules/OPERATIONS.md',
    '.claude/skills/daily-ops/SKILL.md',
    '.claude/skills/autonomous-web-studio/SKILL.md',
  ]) {
    const full = path.join(root, rel)
    if (!fs.existsSync(full)) continue
    const content = fs.readFileSync(full, 'utf-8')
    if (content.includes('all_open_issues')) {
      errors.push(
        `[TrustBoundary] Deprecated untrusted key "all_open_issues" still referenced in ${rel}`
      )
    }
  }

  const dailyFreshnessWf = path.join(
    root,
    '.github',
    'workflows',
    'daily-freshness-check.yml'
  )
  if (fs.existsSync(dailyFreshnessWf)) {
    const wfText = fs.readFileSync(dailyFreshnessWf, 'utf-8')
    if (!wfText.includes('--time-sensitive')) {
      errors.push(
        '[Freshness] .github/workflows/daily-freshness-check.yml must pass --time-sensitive'
      )
    }
  }
  errors.push(...auditAutoIssueWorkflows(root))

  // 公開境界リーク防止ガード（L-11: README・公開画面への内部マネタイズ/組織用語混入禁止 ＆ L-14: --docs-only 対応クレーム検査）
  const readmePath = path.join(root, 'README.md')
  if (fs.existsSync(readmePath)) {
    const readmeText = fs.readFileSync(readmePath, 'utf-8')
    const forbiddenReadmeMatch = readmeText.match(
      /マネタイズ|AdSense|収益目標|収益モデル|月\s*100\s*円|従業員兼最終責任者|AutoGrowth Studio/i
    )
    if (forbiddenReadmeMatch) {
      errors.push(
        `[PublicBoundary] README.md contains internal strategy/monetization term: "${forbiddenReadmeMatch[0]}"`
      )
    }
    for (const hit of findUnqualifiedZeroSendClaims(readmeText)) {
      errors.push(
        `[ClaimAccuracy] README.md contains unqualified zero-send claim "${hit.phrase}" (${hit.reason})`
      )
    }
  }

  // 公開ツール5ファイル横断同期・旧ブランド/廃止呼称ドリフト・POSTMORTEM分類・PIIホールドアウト監査（L-17, L-18, L-22, Issue #56, #95）
  errors.push(...auditStateSize(root))
  errors.push(...auditInstructionSize(root))
  errors.push(...auditPreApprovalScope(root))
  errors.push(...auditPublishedToolSync(root))
  errors.push(...auditBrandAndRoleTerminology(root))
  errors.push(...auditPiiHoldoutAndPublicClaims(root))
  const postmortemPath = path.join(root, 'docs', 'POSTMORTEM_AND_LESSONS.md')
  if (fs.existsSync(postmortemPath)) {
    errors.push(
      ...auditPostmortemClassification(
        fs.readFileSync(postmortemPath, 'utf-8'),
        'docs/POSTMORTEM_AND_LESSONS.md'
      )
    )
  }

  const PUBLIC_BOUNDARY_PAGES = [
    'src/pages/contact.astro',
    'src/pages/about.astro',
    'src/pages/index.astro',
  ]
  for (const rel of PUBLIC_BOUNDARY_PAGES) {
    const full = path.join(root, rel)
    if (!fs.existsSync(full)) continue
    const pageText = fs.readFileSync(full, 'utf-8')
    const forbiddenPageMatch = pageText.match(
      /マネタイズ|非YMYL|収益目標|従業員兼最終責任者|AutoGrowth Studio|Wave\s+\d+\s*予定/i
    )
    if (forbiddenPageMatch) {
      errors.push(
        `[PublicBoundary] ${rel} contains internal jargon: "${forbiddenPageMatch[0]}"`
      )
    }
  }

  // src/data/tools.ts の published ツールとビルド成果物・ページの整合性
  const toolsTs = fs.readFileSync(path.join(root, 'src', 'data', 'tools.ts'), 'utf-8')
  const toolBlocks = toolsTs.match(/\{[\s\S]*?slug:\s*'[^']+'[\s\S]*?\}/g) || []
  const publishedSlugs = []

  for (const block of toolBlocks) {
    const slugMatch = block.match(/slug:\s*'([^']+)'/)
    const statusMatch = block.match(/status:\s*'([^']+)'/)
    if (slugMatch && statusMatch && statusMatch[1] === 'published') {
      publishedSlugs.push(slugMatch[1])
    }
  }

  if (publishedSlugs.length === 0) {
    errors.push('[Registry] No published tools found in src/data/tools.ts')
  }

  for (const slug of publishedSlugs) {
    const astroPage = path.join(root, 'src', 'pages', 'tools', `${slug}.astro`)
    const builtPage = path.join(root, 'dist', 'tools', slug, 'index.html')
    if (!fs.existsSync(astroPage)) {
      errors.push(`[Registry] Missing Astro page for published tool: ${slug}`)
    }
    if (!docsOnly && !fs.existsSync(builtPage)) {
      errors.push(`[Registry] Missing built HTML for published tool: ${slug}`)
    }
  }

  // 単体テスト数の確認
  const testsDir = path.join(root, 'src', 'lib', 'tools', '__tests__')
  const testFiles = fs.existsSync(testsDir)
    ? fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.ts'))
    : []
  if (testFiles.length < publishedSlugs.length) {
    errors.push(
      `[Tests] Expected at least ${publishedSlugs.length} tool unit test files in src/lib/tools/__tests__/, found ${testFiles.length}`
    )
  }

  // LLM料金データ構造（決定的）＆ 時刻依存鮮度/改定日チェック（公開中または明示強制時のみ鮮度/期限警告を発火）
  const enforcePricingFreshness =
    forceTimeSensitivePricing || publishedSlugs.includes('llm-cost-calculator')
  const pricingFile = path.join(root, 'src', 'data', 'llm-pricing.ts')
  const pricingText = fs.readFileSync(pricingFile, 'utf-8')
  const verifiedMatch = pricingText.match(
    /PRICING_LAST_VERIFIED\s*=\s*'(\d{4}-\d{2}-\d{2})'/
  )
  if (!verifiedMatch) {
    errors.push(
      '[Pricing] PRICING_LAST_VERIFIED not found in src/data/llm-pricing.ts'
    )
  } else if (!isValidIsoDateString(verifiedMatch[1])) {
    errors.push(
      `[Pricing] Invalid PRICING_LAST_VERIFIED date: ${verifiedMatch[1]}`
    )
  } else if (enforcePricingFreshness) {
    const verifiedDate = new Date(`${verifiedMatch[1]}T00:00:00Z`)
    const ageDays = (nowMs - verifiedDate.getTime()) / (1000 * 60 * 60 * 24)
    if (ageDays < -1) {
      const msg = `[Pricing] PRICING_LAST_VERIFIED (${verifiedMatch[1]}) cannot be in the future.`
      if (timeSensitive) errors.push(msg)
      else warnings.push(`[Pricing Warning] ${msg}`)
    } else if (ageDays > MAX_PRICING_AGE_DAYS) {
      const msg = `[Pricing] PRICING_LAST_VERIFIED (${verifiedMatch[1]}) is ${Math.floor(ageDays)} days old (> ${MAX_PRICING_AGE_DAYS} days). Re-verify latest LLM models and official rates.`
      if (timeSensitive) errors.push(msg)
      else warnings.push(`[Pricing Warning] ${msg}`)
    }
  }

  // 公式料金ソースURL検査
  const officialSourcesBlockMatch = pricingText.match(
    /export const OFFICIAL_PRICING_SOURCES\s*=\s*\{([\s\S]*?)\}\s*as const/
  )
  const officialSources = {}
  if (!officialSourcesBlockMatch) {
    errors.push(
      '[Pricing] OFFICIAL_PRICING_SOURCES not found in src/data/llm-pricing.ts'
    )
  } else {
    for (const m of officialSourcesBlockMatch[1].matchAll(
      /(\w+)\s*:\s*'(https:\/\/[^']+)'/g
    )) {
      officialSources[m[1]] = m[2]
    }
    for (const provider of REQUIRED_PROVIDERS) {
      if (!officialSources[provider]) {
        errors.push(
          `[Pricing] Missing official https:// URL for provider "${provider}" in OFFICIAL_PRICING_SOURCES`
        )
      }
    }
  }

  const modelBlocks = extractTopLevelArrayObjects(
    pricingText,
    'export const LLM_MODELS'
  )
  if (modelBlocks.length === 0) {
    errors.push(
      '[Pricing] No models found in LLM_MODELS in src/data/llm-pricing.ts'
    )
  }

  const coveredProviders = new Set()
  const seenModelIds = new Set()
  let validBenchmarkModelCount = 0

  const benchmarkSourceBlockMatch = pricingText.match(
    /export const OFFICIAL_BENCHMARK_SOURCE\s*=\s*\{([\s\S]*?)\}\s*as const/
  )
  const officialBenchmarkUrlMatch = benchmarkSourceBlockMatch
    ? benchmarkSourceBlockMatch[1].match(/url:\s*'(https:\/\/[^']+)'/)
    : null
  const officialBenchmarkUrl = officialBenchmarkUrlMatch?.[1] || ''
  if (!officialBenchmarkUrl) {
    errors.push(
      '[Benchmark] OFFICIAL_BENCHMARK_SOURCE.url (https://...) not found in src/data/llm-pricing.ts'
    )
  }

  for (const block of modelBlocks) {
    const idMatch = block.match(/id:\s*'([^']+)'/)
    const providerMatch = block.match(/provider:\s*'([^']+)'/)
    const releasedMatch = block.match(/releasedAt:\s*'([^']+)'/)
    const effectiveUntilMatch = block.match(/priceEffectiveUntil:\s*'([^']+)'/)
    const scheduledMatch = block.match(/scheduledPricing\s*:\s*\{([\s\S]*?)\}/)
    const literalSourceMatch = block.match(/sourceUrl:\s*'([^']+)'/)
    const refSourceMatch = block.match(
      /sourceUrl:\s*OFFICIAL_PRICING_SOURCES\.(\w+)/
    )

    const id = idMatch?.[1] || '(unknown)'
    if (!idMatch) {
      errors.push('[Pricing] Model entry missing id')
    } else {
      if (seenModelIds.has(id)) {
        errors.push(`[Pricing] Duplicate model id detected: ${id}`)
      }
      seenModelIds.add(id)
      if (RETIRED_MODEL_IDS.has(id)) {
        errors.push(
          `[Pricing] Retired or stale legacy model id "${id}" is prohibited in LLM_MODELS.`
        )
      }
    }

    if (!providerMatch) {
      errors.push(`[Pricing] Model "${id}" missing provider`)
    } else {
      coveredProviders.add(providerMatch[1])
    }

    if (!releasedMatch || !/^\d{4}-\d{2}$/.test(releasedMatch[1])) {
      errors.push(
        `[Pricing] Model "${id}" must have releasedAt in YYYY-MM format`
      )
    }

    let resolvedSourceUrl = ''
    if (literalSourceMatch && literalSourceMatch[1].startsWith('https://')) {
      resolvedSourceUrl = literalSourceMatch[1]
    } else if (refSourceMatch && officialSources[refSourceMatch[1]]) {
      resolvedSourceUrl = officialSources[refSourceMatch[1]]
    }
    if (!resolvedSourceUrl) {
      errors.push(`[Pricing] Model "${id}" missing valid https:// sourceUrl`)
    }

    if (effectiveUntilMatch) {
      const untilStr = effectiveUntilMatch[1]
      if (!isValidIsoDateString(untilStr)) {
        errors.push(
          `[Pricing] Model "${id}" has invalid priceEffectiveUntil date: ${untilStr}`
        )
      } else if (enforcePricingFreshness) {
        const expiryMs = new Date(`${untilStr}T23:59:59Z`).getTime()
        const msRemaining = expiryMs - nowMs
        if (msRemaining < 0) {
          const msg = `[Pricing] Price transition deadline expired for "${id}" (priceEffectiveUntil=${untilStr}). Update official pricing.`
          if (timeSensitive) errors.push(msg)
          else warnings.push(`[Pricing Warning] ${msg}`)
        } else if (msRemaining <= TRANSITION_WARN_DAYS * 24 * 60 * 60 * 1000) {
          warnings.push(
            `[Pricing Warning] Upcoming price transition within ${TRANSITION_WARN_DAYS} days: ${id} (until ${untilStr})`
          )
        }
      }
    }

    if (scheduledMatch) {
      const schedBody = scheduledMatch[1]
      const effFromMatch = schedBody.match(/effectiveFrom:\s*'([^']+)'/)
      const schedInputMatch = schedBody.match(/inputPerMillionUsd:\s*([\d.]+)/)
      const schedOutputMatch = schedBody.match(/outputPerMillionUsd:\s*([\d.]+)/)
      const schedCachedMatch = schedBody.match(
        /cachedInputPerMillionUsd:\s*([\d.]+)/
      )
      const schedNotesMatch = schedBody.match(/notes:\s*'([^']*)'/)

      if (!effFromMatch || !isValidIsoDateString(effFromMatch[1])) {
        errors.push(
          `[Pricing] Model "${id}" scheduledPricing must have valid effectiveFrom YYYY-MM-DD`
        )
      } else if (effectiveUntilMatch && isValidIsoDateString(effectiveUntilMatch[1])) {
        const untilMs = new Date(`${effectiveUntilMatch[1]}T00:00:00Z`).getTime()
        const fromMs = new Date(`${effFromMatch[1]}T00:00:00Z`).getTime()
        if (fromMs - untilMs !== 24 * 60 * 60 * 1000) {
          errors.push(
            `[Pricing] Model "${id}" scheduledPricing.effectiveFrom (${effFromMatch[1]}) must be the exact day after priceEffectiveUntil (${effectiveUntilMatch[1]})`
          )
        }
      }

      if (!schedInputMatch || !schedOutputMatch || !schedCachedMatch) {
        errors.push(
          `[Pricing] Model "${id}" scheduledPricing missing numeric rates`
        )
      } else {
        const sInput = Number(schedInputMatch[1])
        const sOutput = Number(schedOutputMatch[1])
        const sCached = Number(schedCachedMatch[1])
        if (
          !Number.isFinite(sInput) ||
          !Number.isFinite(sOutput) ||
          !Number.isFinite(sCached) ||
          sCached < 0 ||
          sCached > sInput ||
          sInput > sOutput
        ) {
          errors.push(
            `[Pricing] Model "${id}" scheduledPricing rates violate 0 <= cached <= input <= output`
          )
        }
      }

      if (!schedNotesMatch || !schedNotesMatch[1].trim()) {
        errors.push(
          `[Pricing] Model "${id}" scheduledPricing must include non-empty notes`
        )
      }
    }

    // ベンチマーク構造・範囲・出典チェック（Issue #79）
    const benchMatch = block.match(/benchmarks\s*:\s*\{([\s\S]*?)\}/)
    if (!benchMatch) {
      errors.push(`[Benchmark] Model "${id}" missing benchmarks profile`)
    } else {
      const benchBody = benchMatch[1]
      const overallMatch = benchBody.match(/overall:\s*(null|-?[\d.]+)/)
      const codingMatch = benchBody.match(/coding:\s*(null|-?[\d.]+)/)
      const benchUrlLiteral = benchBody.match(/sourceUrl:\s*'([^']+)'/)
      const benchUrlRef = benchBody.includes('OFFICIAL_BENCHMARK_SOURCE.url')

      for (const [metricName, m] of [
        ['overall', overallMatch],
        ['coding', codingMatch],
      ]) {
        if (!m) {
          errors.push(
            `[Benchmark] Model "${id}" benchmarks missing "${metricName}" field`
          )
        } else if (m[1] !== 'null') {
          const val = Number(m[1])
          if (!Number.isFinite(val) || val <= 0 || val > 100) {
            errors.push(
              `[Benchmark] Model "${id}" benchmarks.${metricName} (${m[1]}) must be null or in (0, 100]`
            )
          }
        }
      }

      if (overallMatch && overallMatch[1] !== 'null') {
        validBenchmarkModelCount += 1
      }

      const resolvedBenchUrl = benchUrlRef
        ? officialBenchmarkUrl
        : benchUrlLiteral?.[1] || ''
      if (!resolvedBenchUrl.startsWith('https://')) {
        errors.push(
          `[Benchmark] Model "${id}" benchmarks.sourceUrl must be a valid https:// URL`
        )
      }
    }
  }

  if (
    modelBlocks.length > 0 &&
    validBenchmarkModelCount < Math.ceil(modelBlocks.length * 0.5)
  ) {
    errors.push(
      `[Benchmark] At least 50% of LLM_MODELS must have non-null overall benchmark scores (found ${validBenchmarkModelCount}/${modelBlocks.length})`
    )
  }

  for (const provider of REQUIRED_PROVIDERS) {
    if (!coveredProviders.has(provider)) {
      errors.push(
        `[Pricing] Provider "${provider}" has no models in LLM_MODELS`
      )
    }
  }

  return {
    errors,
    warnings,
    stats: {
      memoryFilesCount: REQUIRED_MEMORY_FILES.length,
      publishedCount: publishedSlugs.length,
      testFilesCount: testFiles.length,
      modelCount: modelBlocks.length,
      verifiedDate: verifiedMatch?.[1] || 'unknown',
      timeSensitive,
    },
  }
}

function isDirectExecution() {
  if (!process.argv[1]) return false
  const selfPath = path.resolve(fileURLToPath(import.meta.url))
  const entryPath = path.resolve(process.argv[1])
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath
}

if (isDirectExecution()) {
  const docsOnly = process.argv.includes('--docs-only')
  const timeSensitive = process.argv.includes('--time-sensitive')
  const nowArg = process.argv.find((a) => a.startsWith('--now='))
  const now = nowArg ? nowArg.slice('--now='.length) : new Date()

  const { errors, warnings, stats } = runOrgMemoryAudit({
    root: process.cwd(),
    docsOnly,
    timeSensitive,
    now,
  })

  for (const warning of warnings) {
    console.log(warning)
  }

  if (errors.length > 0) {
    console.error('audit:memory FAILED:')
    for (const err of errors) {
      console.error(`  - ${err}`)
    }
    process.exit(1)
  }

  console.log(
    `audit:memory PASSED (${stats.memoryFilesCount} memory files, ${stats.publishedCount} published tools, ${stats.testFilesCount} test suites, ${stats.modelCount} current LLM models verified ${stats.verifiedDate}, mode=${stats.timeSensitive ? 'time-sensitive' : 'deterministic'}).`
  )
}
