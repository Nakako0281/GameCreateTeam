import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PHOTO_SAVE_RESULTS, PHOTO_TO_PDF_RESULTS } from '../photo-location-results'

/** 記録の README にある結果の表を、操作名をキーにして読む */
function readTable(file: string, header: string) {
  const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/)
  const start = lines.findIndex((l) => l.startsWith(`| ${header} |`))
  expect(start, `${file} に結果の表がある`).toBeGreaterThanOrEqual(0)
  const rows = new Map<string, string[]>()
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break
    const [name, ...cells] = line.split('|').slice(1, -1).map((c) => c.trim().replace(/\*\*/g, ''))
    rows.set(name, cells)
  }
  return rows
}

const editing = readTable('docs/experiments/photo-editing/README.md', '操作')
const toPdf = readTable('docs/experiments/photo-to-pdf/README.md', 'PDF の作り方')
const results = [...PHOTO_SAVE_RESULTS, ...PHOTO_TO_PDF_RESULTS]

describe('撮影場所のページの表 (#177)', () => {
  it.each(results.map((r) => [r.source, r] as const))('記録と一致する: %s', (source, row) => {
    const e = editing.get(source)
    const p = toPdf.get(source)
    expect(Boolean(e) !== Boolean(p), 'どちらか一方の記録にだけある').toBe(true)
    // PDF の記録は「機種名・撮影日時」が1列
    const [location, model, takenAt] = e ?? [p![0], p![1], p![1]]
    expect([row.location, row.model, row.takenAt]).toEqual([location, model, takenAt])
  })

  it('測った結果を1つも落とさない', () => {
    const used = new Set(results.map((r) => r.source))
    expect(used.size).toBe(results.length)
    // 写真を直接開く Chrome 系の行は、画面操作の記録の Chrome・Edge の行に含まれる
    const merged = 'Chrome 系ブラウザの PDF 保存（写真を直接開く）'
    expect([...editing.keys(), ...toPdf.keys()].filter((k) => !used.has(k))).toEqual([merged])
  })
})
