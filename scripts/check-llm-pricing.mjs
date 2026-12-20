#!/usr/bin/env node
/**
 * LLM料金表（src/data/llm-pricing.ts）と、4社の公式料金ページの差分検知（Issue #90）
 *
 * 公式ページへ GET だけを行う。APIキーは使わない。
 * - 取得できない・表の形が変わって読めない場合は「差分なし」にせず unreadable として返す。
 * - 結果は自動起票の本文に載り、AI が信頼済みとして読む。外部ページ由来で載せるのは数値・日付・件数だけで、
 *   文章やモデル名は転記しない（L-12）。
 * - 比べるのは基準単価だけ。長文向けの割増し単価（段階制）は対象外。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PRICE_KEYS = ['input', 'output', 'cached']
const KEY_LABELS = { input: '入力', output: '出力', cached: 'キャッシュ読込' }
const SAFE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+){0,8}$/
const DEPRECATED_RE = /\b(?:deprecated|retired|discontinued|sunset|shut ?down)\b/i
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** 'GPT-6.2 Sol' / 'gpt-6.2-sol' / 'gpt-6-2-sol' を同じキーにそろえる */
export function normalizeModelId(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[.\s]+/g, '-')
}

function firstUsd(text) {
  const m = /\$\s?(\d+(?:\.\d+)?)/.exec(String(text ?? ''))
  return m ? Number(m[1]) : null
}

function stripTags(html) {
  return String(html).replace(/<sup\b[\s\S]*?<\/sup>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function tableRows(html) {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]))
  )
}

/** 数値がそろい、キャッシュ読込 <= 入力 <= 出力 を満たす行だけを採用する（列の取り違えを防ぐ） */
function addModel(models, id, price, extra = {}) {
  const key = normalizeModelId(id)
  if (!SAFE_ID_RE.test(key)) return
  if (!PRICE_KEYS.every((k) => Number.isFinite(price[k]))) return
  if (!(price.cached >= 0 && price.cached <= price.input && price.input <= price.output)) return
  if (!models.has(key)) models.set(key, { ...price, ...extra })
}

/**
 * 全モデルの行は island の props にあり、列名がない。列名つきで表示されている表と突き合わせ、
 * 列の並びが変わっていないと確かめられたときだけ採用する。
 */
export function parseOpenAi(html) {
  const models = new Map()
  const text = String(html).replace(/&quot;/g, '"')
  const start = text.indexOf('"tier":[0,"standard"]')
  if (start === -1) return models
  const nextTier = text.indexOf('"tier":[0,"', start + 1)
  const section = text.slice(start, nextTier === -1 ? undefined : nextTier)
  const rowRe = /\[\[0,"([a-z0-9.-]+)"\],\[0,([\d.]+)\],\[0,([\d.]+)\],\[0,[^\]]*\],\[0,([\d.]+)\]/g
  for (const m of section.matchAll(rowRe)) {
    addModel(models, m[1], { input: Number(m[2]), cached: Number(m[3]), output: Number(m[4]) })
  }

  const rows = tableRows(section)
  const header = rows.find((r) => r.includes('Input') && r.includes('Output') && r.includes('Cached input'))
  let confirmed = 0
  for (const row of header ? rows : []) {
    const known = models.get(normalizeModelId(row[0] ?? ''))
    if (!known) continue
    const same =
      firstUsd(row[header.indexOf('Input')]) === known.input &&
      firstUsd(row[header.indexOf('Output')]) === known.output &&
      firstUsd(row[header.indexOf('Cached input')]) === known.cached
    if (!same) return new Map()
    confirmed += 1
  }
  return confirmed > 0 ? models : new Map()
}

/** 最初の「Base input tokens」の表だけを読む（Batch・Fast の表は対象外） */
export function parseAnthropic(markdown) {
  const models = new Map()
  let header = null
  for (const line of String(markdown).split(/\r?\n/)) {
    if (!line.startsWith('|')) {
      if (header) break
      continue
    }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    if (!header) {
      if (cells[0] === 'Model' && cells.includes('Base input tokens')) header = cells
      continue
    }
    const at = (name) => firstUsd(cells[header.indexOf(name)])
    // 長文向けの割増し行は、表の基準単価ではない
    if (/\(for prompts over /i.test(cells[0])) continue
    addModel(
      models,
      cells[0].replace(/\s*\(.*$/, ''),
      { input: at('Base input tokens'), output: at('Output tokens'), cached: at('Cache hits and refreshes') },
      { deprecated: DEPRECATED_RE.test(cells[0]) }
    )
  }
  return models
}

function toIsoDate(text) {
  const m = /^(\w+) (\d{1,2}), (\d{4})$/.exec(text)
  const month = m ? MONTHS.indexOf(m[1]) + 1 : 0
  return month ? `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null
}

/** 「Gemini 4 Argon is deprecated」のように、そのモデル自身を主語にした文だけを廃止予定とみなす */
function saysDeprecated(intro, names) {
  if (/\*\*deprecated\b/i.test(intro)) return true
  // 段落で区切ってから文に分ける（見出しやリンクだけの行を、次の文の主語と取り違えないため）
  const sentences = intro
    .split(/\r?\n\s*\n/)
    .flatMap((paragraph) => paragraph.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/))
  return sentences.some((sentence) => {
    const at = sentence.search(DEPRECATED_RE)
    const subject = sentence.slice(0, Math.max(at, 0)).toLowerCase()
    return [...names, 'this model'].some((name) => subject.includes(name.toLowerCase()))
  })
}

export function parseGoogle(markdown) {
  const models = new Map()
  for (const section of String(markdown).split(/^## /m).slice(1)) {
    const heading = /^([^\n]*?)\s*\{% id="([a-z0-9.-]+)" %\}/.exec(section)
    const standard = /\{% tab title="Standard" %\}([\s\S]*?)\{% \/tab %\}/.exec(section)?.[1]
    if (!heading || !standard) continue
    const [, name, id] = heading
    const paid = {}
    const next = {}
    const starts = new Set()
    let scheduleUnreadable = false
    for (const row of standard.split(/^\s*---\s*$/m)) {
      const cells = row.split(/^\s*\* /m).slice(1).map((c) => c.trim())
      const key = /^Input price/.test(cells[0] ?? '')
        ? 'input'
        : /^Output price/.test(cells[0] ?? '')
          ? 'output'
          : /^Context caching price/.test(cells[0] ?? '')
            ? 'cached'
            : null
      if (!key || cells.length < 3) continue
      // キャッシュの保管料は比較対象外
      const cell = cells[2].split('\n').filter((line) => !/storage price/i.test(line)).join('\n')
      paid[key] = firstUsd(cell)
      const change = /\$\s?(\d+(?:\.\d+)?)\s*(?:\([^)]*\)\s*)?starting\s+(\w+ \d{1,2}, \d{4})/.exec(cell)
      const from = change && toIsoDate(change[2])
      if (from) {
        next[key] = Number(change[1])
        starts.add(from)
      } else if (/\bstarting\b/i.test(cell)) {
        scheduleUnreadable = true
      }
    }
    if (starts.size > 1) scheduleUnreadable = true
    // 一部の項目だけが変わる改定では、変わらない項目に今の単価を使う
    const scheduled = starts.size === 1 && !scheduleUnreadable ? { from: [...starts][0], ...paid, ...next } : null
    addModel(models, id, paid, {
      scheduled,
      scheduleUnreadable,
      deprecated: saysDeprecated(section.slice(section.indexOf('\n'), section.indexOf('{% tab title=')), [name, id]),
    })
  }
  return models
}

/** 料金表の基準に合わせ、Peak の単価を読む */
export function parseDeepSeek(html) {
  const models = new Map()
  const rows = tableRows(String(html))
  const ids = rows.find((r) => r[0] === 'MODEL')?.slice(1) ?? []
  const prices = ids.map(() => ({}))
  let key = null
  for (const row of rows) {
    const label = row.join(' ')
    if (/CACHE HIT/.test(label)) key = 'cached'
    else if (/CACHE MISS/.test(label)) key = 'input'
    else if (/1M OUTPUT TOKENS/.test(label)) key = 'output'
    const peakAt = row.indexOf('PEAK')
    if (!key || peakAt === -1 || row.length - peakAt - 1 !== ids.length) continue
    ids.forEach((_, i) => {
      prices[i][key] ??= firstUsd(row[peakAt + 1 + i])
    })
  }
  ids.forEach((id, i) => addModel(models, id, prices[i]))
  return models
}

// 取得先と、転送先として認める公式ホスト（2026-12-12 に実測）。それ以外へ転送されたら読まない
export const SOURCES = {
  OpenAI: { url: 'https://platform.openai.com/docs/pricing', hosts: ['platform.openai.com', 'developers.openai.com'], parse: parseOpenAi },
  Anthropic: { url: 'https://platform.claude.com/docs/en/about-claude/pricing.md', hosts: ['platform.claude.com'], parse: parseAnthropic },
  Google: { url: 'https://ai.google.dev/gemini-api/docs/pricing', hosts: ['ai.google.dev', 'aistudio.google.com'], parse: parseGoogle },
  DeepSeek: { url: 'https://api-docs.deepseek.com/quick_start/pricing', hosts: ['api-docs.deepseek.com'], parse: parseDeepSeek },
}

function ratesOf(entry) {
  return {
    input: entry.inputPerMillionUsd,
    output: entry.outputPerMillionUsd,
    cached: entry.cachedInputPerMillionUsd,
  }
}

function diffRates(ours, official) {
  return PRICE_KEYS.filter((k) => Math.abs(ours[k] - official[k]) > 1e-9).map(
    (k) => `${KEY_LABELS[k]} $${ours[k]} → $${official[k]}`
  )
}

/** 表の1モデルを公式の値と比べ、直すべき点を返す */
export function compareModel(model, official, today) {
  if (!official) return ['公式の料金ページに見つからない（提供終了または名称変更の可能性）']
  const findings = []
  const schedule = model.scheduledPricing
  const switched = Boolean(schedule && today >= schedule.effectiveFrom)
  // 改定日を過ぎても公式ページに新旧の単価が並んでいる間は、新しいほうを現在の単価とみなす
  const current = official.scheduled && official.scheduled.from <= today ? official.scheduled : official
  const changed = diffRates(ratesOf(switched ? schedule : model), current)
  if (changed.length > 0) findings.push(`単価が違う: ${changed.join(' / ')}`)
  if (official.deprecated) findings.push('公式ページに廃止予定・提供終了の記載がある')

  const pending = schedule && !switched ? schedule : null
  if (official.scheduled && official.scheduled.from > today) {
    if (!pending) {
      findings.push(`${official.scheduled.from} からの価格改定が表に入っていない`)
    } else {
      const later = diffRates(ratesOf(pending), official.scheduled)
      if (pending.effectiveFrom !== official.scheduled.from) {
        later.push(`改定日 ${pending.effectiveFrom} → ${official.scheduled.from}`)
      }
      if (later.length > 0) findings.push(`改定予定が違う: ${later.join(' / ')}`)
    }
  } else if (official.scheduleUnreadable) {
    findings.push('公式ページに価格改定の予定があるが、内容を自動で読み取れない')
  } else if (pending) {
    findings.push(`${pending.effectiveFrom} の改定予定を公式ページで確認できない`)
  }
  return findings
}

/** 一時的な失敗で起票しないよう、間隔を空けて3回まで試す。読めなければ null */
async function fetchOfficialPage({ url, hosts }, { fetchImpl, timeoutMs, retryDelayMs }) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt))
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) })
      if (res.url && !hosts.includes(new URL(res.url).hostname)) return null
      if (res.status === 200) return await res.text()
    } catch {
      // 次の試行へ
    }
  }
  return null
}

export async function checkLlmPricing({
  models,
  published,
  today,
  fetchImpl = fetch,
  timeoutMs = 30000,
  retryDelayMs = 10000,
}) {
  const findings = []
  const unreadable = []
  const unlisted = []
  for (const [provider, source] of Object.entries(SOURCES)) {
    const ours = models.filter((m) => m.provider === provider)
    const page = await fetchOfficialPage(source, { fetchImpl, timeoutMs, retryDelayMs })
    const official = page === null ? new Map() : source.parse(page)
    // 1件も一致しないときは、全モデルの提供終了ではなくページの形の変化とみなす
    if (!ours.some((m) => official.has(normalizeModelId(m.id)))) {
      unreadable.push(provider)
      continue
    }
    for (const model of ours) {
      for (const detail of compareModel(model, official.get(normalizeModelId(model.id)), today)) {
        findings.push({ provider, id: model.id, detail })
      }
    }
    const known = new Set(ours.map((m) => normalizeModelId(m.id)))
    const others = [...official].filter(([id, o]) => !known.has(id) && !o.deprecated).map(([id]) => id)
    if (others.length > 0) unlisted.push({ provider, ids: others })
  }
  const status = findings.length > 0 ? 'changed' : unreadable.length > 0 ? 'unreadable' : 'ok'
  // ツールが非公開の間は、利用者に影響がないので起票しない（#83 と同じ扱い）
  return { status, notify: published && status !== 'ok', published, checked_on: today, findings, unreadable, unlisted }
}

/** @param showIds 手元で読むときだけ true。Issue には外部ページ由来のモデル名を載せない（L-12） */
export function formatReport(result, { showIds = false } = {}) {
  const lines = [`確認日: ${result.checked_on}（日本時間）`, '']
  if (result.findings.length > 0) {
    lines.push('### 公式ページとの差分（表の値 → 公式の値、USD / 100万トークン）')
    lines.push(...result.findings.map((f) => `- ${f.provider} \`${f.id}\`: ${f.detail}`), '')
  }
  if (result.unreadable.length > 0) {
    lines.push('### 自動では確認できなかった提供元')
    lines.push(`- ${result.unreadable.join(' / ')}（ページに接続できないか、表の形が変わった可能性）`, '')
  }
  if (result.unlisted.length > 0) {
    lines.push('### 参考: 公式ページにあり、表にないモデル')
    const describe = (u) => (showIds ? u.ids.join(' / ') : `${u.ids.length}件`)
    lines.push(...result.unlisted.map((u) => `- ${u.provider}: ${describe(u)}`), '')
  }
  if (result.status === 'ok') lines.push('差分はありません。')
  return lines.join('\n').trim()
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
  const { LLM_MODELS } = await import('../src/data/llm-pricing.ts')
  const { PUBLISHED_TOOLS } = await import('../src/data/tools.ts')
  const result = await checkLlmPricing({
    models: LLM_MODELS,
    published: PUBLISHED_TOOLS.some((t) => t.slug === 'llm-cost-calculator'),
    today: new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10),
  })
  console.log(formatReport(result, { showIds: !process.env.GITHUB_OUTPUT }))
  if (process.env.GITHUB_OUTPUT) {
    const mark = `PRICING_EOF_${Date.now()}`
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `status=${result.status}\nnotify=${result.notify}\nreport<<${mark}\n${formatReport(result)}\n${mark}\n`
    )
  }
  process.exitCode = result.status === 'ok' ? 0 : 1
}
