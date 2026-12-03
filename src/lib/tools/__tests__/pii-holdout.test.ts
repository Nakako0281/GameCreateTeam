import { describe, expect, it } from 'vitest'
import holdoutRaw from './fixtures/pii-holdout-corpus.json'
import {
  DEFAULT_MASK_OPTIONS,
  maskPiiText,
  restoreMaskedText,
  type PiiCategory,
} from '../pii-masker'

interface ExpectedEntity {
  category: PiiCategory
  text: string
}

interface HoldoutCase {
  id: string
  docType:
    | 'email'
    | 'chat'
    | 'minutes'
    | 'inquiry'
    | 'log'
    | 'contract'
    | 'negative'
  text: string
  expected: ExpectedEntity[]
  mustNotMask?: string[]
}

interface HoldoutCorpusFile {
  version: string
  createdAt: string
  authoringProtocol: string
  description: string
  cases: HoldoutCase[]
}

const TOKEN_PLACEHOLDERS: Record<string, string> = {
  '{{FAKE_AWS_KEY_1}}': ['AKIA', '0000', 'EXAMPLE', '00001'].join(''),
  '{{FAKE_GHP_TOKEN_1}}': [
    'ghp_',
    'aB12cD34eF56gH78',
    'iJ90kL12mN34oP56qR78',
  ].join(''),
  '{{FAKE_SLACK_TOKEN_1}}': [
    'xoxb-',
    '111122223333-',
    '444455556666-',
    'SampleSlackTok',
  ].join(''),
  '{{FAKE_GOOGLE_KEY_1}}': [
    'AIza',
    'SyDummySampleKey',
    'ForUnitTestOnly12345',
  ].join(''),
  '{{FAKE_JWT_1}}': [
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
    'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IlNhbXBsZSJ9',
    'dummysignature1234567890abcdef',
  ].join('.'),
  '{{FAKE_PEM_KEY_1}}': [
    '-----BEGIN ',
    'PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQCtest\n-----END ',
    'PRIVATE KEY-----',
  ].join(''),
}

function hydratePlaceholders(value: string): string {
  let out = value
  for (const [placeholder, actual] of Object.entries(TOKEN_PLACEHOLDERS)) {
    out = out.split(placeholder).join(actual)
  }
  return out
}

const TRACKED_CATEGORIES: PiiCategory[] = [
  'apiKey',
  'email',
  'phone',
  'postalCode',
  'ipv4',
  'creditCard',
  'myNumber',
  'organization',
  'personName',
]

const FORMAT_BASED_CATEGORIES: PiiCategory[] = [
  'apiKey',
  'email',
  'phone',
  'postalCode',
  'ipv4',
  'creditCard',
  'myNumber',
]

interface CategoryCounters {
  tp: number
  fp: number
  fn: number
  expectedTotal: number
  fullCovered: number
  overCapture: number
  partialLeak: number
  fullMiss: number
}

function computeStats(c: CategoryCounters) {
  const strictRecall = c.tp + c.fn === 0 ? 1 : c.tp / (c.tp + c.fn)
  const zeroLeakRecall =
    c.expectedTotal === 0 ? 1 : c.fullCovered / c.expectedTotal
  const precision = c.tp + c.fp === 0 ? 1 : c.tp / (c.tp + c.fp)
  const f1 =
    strictRecall + precision === 0
      ? 0
      : (2 * strictRecall * precision) / (strictRecall + precision)
  return { strictRecall, zeroLeakRecall, precision, f1 }
}

/**
 * テキスト内の各期待エンティティ出現位置を文字単位で照合し、
 * 完全一致 / 過大取得(全文字被覆・漏洩0) / 部分漏洩 / 完全未検出 を厳密に分類する。
 */
function classifyOccurrenceCoverage(
  text: string,
  expectedText: string,
  expectedCategory: PiiCategory,
  searchFrom: number,
  coveredChars: Uint8Array,
  spans: Array<{ start: number; end: number; category: PiiCategory }>
): {
  nextPos: number
  kind: 'exact' | 'overCapture' | 'partialLeak' | 'fullMiss'
} {
  const idx = text.indexOf(expectedText, searchFrom)
  const start = idx >= 0 ? idx : text.indexOf(expectedText)
  if (start < 0) {
    return { nextPos: searchFrom, kind: 'fullMiss' }
  }
  const end = start + expectedText.length
  const nextPos = start + expectedText.length

  const isExact = spans.some(
    (s) => s.start === start && s.end === end && s.category === expectedCategory
  )
  if (isExact) {
    return { nextPos, kind: 'exact' }
  }

  let coveredCount = 0
  for (let i = start; i < end; i++) {
    if (coveredChars[i] === 1) coveredCount += 1
  }
  if (coveredCount === expectedText.length) {
    return { nextPos, kind: 'overCapture' }
  }
  if (coveredCount > 0) {
    return { nextPos, kind: 'partialLeak' }
  }
  return { nextPos, kind: 'fullMiss' }
}

describe('pii-masker independent blind holdout corpus (Issue #95)', () => {
  const holdout = holdoutRaw as HoldoutCorpusFile

  it('maintains blind holdout metadata, >= 40 cases, and covers all 9 tracked PII categories', () => {
    expect(holdout.authoringProtocol).toBeTruthy()
    expect(holdout.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(holdout.cases.length).toBeGreaterThanOrEqual(40)

    const covered = new Set(
      holdout.cases.flatMap((c) => c.expected.map((e) => e.category))
    )
    for (const cat of TRACKED_CATEGORIES) {
      expect(covered.has(cat), `Holdout missing category: ${cat}`).toBe(true)
    }
  })

  it('records separate blind holdout StrictRecall, TrueZeroLeakRecall, and OverCapture vs PartialLeak in CI without leaking corpus text', () => {
    const emptyCounter = (): CategoryCounters => ({
      tp: 0,
      fp: 0,
      fn: 0,
      expectedTotal: 0,
      fullCovered: 0,
      overCapture: 0,
      partialLeak: 0,
      fullMiss: 0,
    })

    const counters: Record<PiiCategory, CategoryCounters> = {
      apiKey: emptyCounter(),
      email: emptyCounter(),
      phone: emptyCounter(),
      postalCode: emptyCounter(),
      ipv4: emptyCounter(),
      creditCard: emptyCounter(),
      myNumber: emptyCounter(),
      organization: emptyCounter(),
      personName: emptyCounter(),
      custom: emptyCounter(),
    }

    let fpCount = 0
    let fnCount = 0
    let mustNotMaskViolations = 0

    for (const item of holdout.cases) {
      const text = hydratePlaceholders(item.text)
      const res = maskPiiText(text, DEFAULT_MASK_OPTIONS)

      // 失敗時にホールドアウト本文の差分をログ出力しないよう boolean で検証する（03監査反映）
      const restored = restoreMaskedText(res.maskedText, res.entries)
      expect(
        restored.restoredText === text,
        `Round-trip mismatch on ${item.id}`
      ).toBe(true)
      expect(
        restored.unresolvedTokens.length,
        `Unresolved tokens remained on ${item.id}`
      ).toBe(0)

      for (const safeTerm of item.mustNotMask ?? []) {
        const hit = res.entries.find(
          (e) =>
            e.count > 0 &&
            (e.original === safeTerm ||
              e.original.includes(safeTerm) ||
              safeTerm.includes(e.original))
        )
        if (hit) {
          mustNotMaskViolations += 1
        }
      }

      // 文字単位の被覆配列を構築（部分漏洩を非漏洩と誤計上しない厳密検証・05監査反映）
      const coveredChars = new Uint8Array(text.length)
      for (const span of res.spans) {
        for (let i = span.start; i < span.end; i++) {
          coveredChars[i] = 1
        }
      }

      const cursorByValue = new Map<string, number>()
      const expectedMap = new Map<string, number>()
      for (const exp of item.expected) {
        const hydrated = hydratePlaceholders(exp.text)
        const key = `${exp.category}::${hydrated}`
        expectedMap.set(key, (expectedMap.get(key) ?? 0) + 1)

        const searchFrom = cursorByValue.get(hydrated) ?? 0
        const cov = classifyOccurrenceCoverage(
          text,
          hydrated,
          exp.category,
          searchFrom,
          coveredChars,
          res.spans
        )
        cursorByValue.set(hydrated, cov.nextPos)

        const c = counters[exp.category]
        c.expectedTotal += 1
        if (cov.kind === 'exact') {
          c.fullCovered += 1
        } else if (cov.kind === 'overCapture') {
          c.fullCovered += 1
          c.overCapture += 1
        } else if (cov.kind === 'partialLeak') {
          c.partialLeak += 1
        } else {
          c.fullMiss += 1
        }
      }

      const predictedMap = new Map<string, number>()
      for (const pred of res.entries) {
        if (pred.count <= 0) continue
        const key = `${pred.category}::${pred.original}`
        predictedMap.set(key, (predictedMap.get(key) ?? 0) + pred.count)
      }

      const allKeys = new Set([...expectedMap.keys(), ...predictedMap.keys()])
      for (const key of allKeys) {
        const sepIdx = key.indexOf('::')
        const cat = key.slice(0, sepIdx) as PiiCategory
        const expCount = expectedMap.get(key) ?? 0
        const predCount = predictedMap.get(key) ?? 0

        const tp = Math.min(expCount, predCount)
        const fp = Math.max(0, predCount - expCount)
        const fn = Math.max(0, expCount - predCount)

        counters[cat].tp += tp
        counters[cat].fp += fp
        counters[cat].fn += fn
        fpCount += fp
        fnCount += fn
      }
    }

    const total: CategoryCounters = emptyCounter()
    const summaryRows: Record<string, Record<string, string | number>> = {}

    for (const cat of TRACKED_CATEGORIES) {
      const c = counters[cat]
      total.tp += c.tp
      total.fp += c.fp
      total.fn += c.fn
      total.expectedTotal += c.expectedTotal
      total.fullCovered += c.fullCovered
      total.overCapture += c.overCapture
      total.partialLeak += c.partialLeak
      total.fullMiss += c.fullMiss

      const s = computeStats(c)
      summaryRows[cat] = {
        N: c.expectedTotal,
        TP: c.tp,
        FP: c.fp,
        FN: c.fn,
        OverCapture: c.overCapture,
        PartialLeak: c.partialLeak,
        FullMiss: c.fullMiss,
        StrictRecall: `${(s.strictRecall * 100).toFixed(1)}%`,
        ZeroLeakRecall: `${(s.zeroLeakRecall * 100).toFixed(1)}%`,
        Precision: `${(s.precision * 100).toFixed(1)}%`,
        F1: `${(s.f1 * 100).toFixed(1)}%`,
      }
    }

    const overall = computeStats(total)
    summaryRows.OVERALL = {
      N: total.expectedTotal,
      TP: total.tp,
      FP: total.fp,
      FN: total.fn,
      OverCapture: total.overCapture,
      PartialLeak: total.partialLeak,
      FullMiss: total.fullMiss,
      StrictRecall: `${(overall.strictRecall * 100).toFixed(1)}%`,
      ZeroLeakRecall: `${(overall.zeroLeakRecall * 100).toFixed(1)}%`,
      Precision: `${(overall.precision * 100).toFixed(1)}%`,
      F1: `${(overall.f1 * 100).toFixed(1)}%`,
    }

    // 重要: ホールドアウトの中身（個別文・FN/FP文字列）をログへ吐き出さず、集計指標のみCI記録する
    console.info(
      `[PII Blind Holdout] Protocol=${holdout.authoringProtocol} | Cases=${holdout.cases.length} | Entities=${total.expectedTotal} | FP=${fpCount} | FN=${fnCount} | OverCapture=${total.overCapture} | PartialLeak=${total.partialLeak} | FullMiss=${total.fullMiss} | TrapViolations=${mustNotMaskViolations}`
    )
    console.info(JSON.stringify(summaryRows, null, 2))

    // 過学習を避けるためホールドアウトに過剰なしきい値を課さず、最低限の退行防止ラインのみ検証する
    expect(mustNotMaskViolations).toBe(0)
    for (const cat of FORMAT_BASED_CATEGORIES) {
      const s = computeStats(counters[cat])
      expect(
        s.zeroLeakRecall,
        `Format-based category ${cat} ZeroLeakRecall dropped below 0.85`
      ).toBeGreaterThanOrEqual(0.85)
    }
    expect(overall.zeroLeakRecall).toBeGreaterThanOrEqual(0.75)
    expect(overall.precision).toBeGreaterThanOrEqual(0.8)
  })
})
