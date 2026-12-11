import { describe, expect, it } from 'vitest'
import { calculateAllModelCosts, computeBenchmarkComparison } from '../llm-cost'
import {
  SCATTER_COMPACT_BREAKPOINT,
  SCATTER_DEFAULT_WIDTH,
  SCATTER_MAX_WIDTH,
  SCATTER_MIN_WIDTH,
  computeScatterLayout,
  estimateLabelWidth,
  formatCompactJpy,
  numberParetoPoints,
  resolveScatterWidth,
  type ScatterLayout,
} from '../llm-scatter-layout'

const rows = calculateAllModelCosts({
  inputTokens: 2000,
  outputTokens: 800,
  monthlyRequests: 1000,
  cacheHitRatePercent: 0,
  useBatchApi: false,
  usdToJpy: 155,
  asOfDate: '2026-12-01',
})
const measured = computeBenchmarkComparison(rows, 'overall').measured

function labelBox(layout: ScatterLayout, idx: number) {
  const pt = layout.mappedPoints[idx]
  const w = estimateLabelWidth(pt.labelText)
  const x1 = pt.labelAnchor === 'end' ? pt.labelX - w : pt.labelAnchor === 'middle' ? pt.labelX - w / 2 : pt.labelX
  return { x1, x2: x1 + w, y1: pt.labelY - 11, y2: pt.labelY + 3 }
}

describe('resolveScatterWidth', () => {
  it('未計測（0・NaN）は既定幅、範囲外は上下限へ丸める', () => {
    expect(resolveScatterWidth(0)).toBe(SCATTER_DEFAULT_WIDTH)
    expect(resolveScatterWidth(Number.NaN)).toBe(SCATTER_DEFAULT_WIDTH)
    expect(resolveScatterWidth(120)).toBe(SCATTER_MIN_WIDTH)
    expect(resolveScatterWidth(2000)).toBe(SCATTER_MAX_WIDTH)
    expect(resolveScatterWidth(341.6)).toBe(342)
  })
})

describe('formatCompactJpy', () => {
  it('1万円以上は万円表記に縮める', () => {
    expect(formatCompactJpy(980)).toBe('980円')
    expect(formatCompactJpy(12_345)).toBe('1.2万円')
    expect(formatCompactJpy(250_000)).toBe('25万円')
  })
})

describe('computeScatterLayout', () => {
  it('前提: 実データで複数のパレート最適モデルが存在する', () => {
    expect(measured.length).toBeGreaterThan(3)
    expect(measured.filter((p) => p.isParetoOptimal).length).toBeGreaterThan(1)
  })

  it('点が無ければ null', () => {
    expect(computeScatterLayout([], 400)).toBeNull()
  })

  it('スマホ幅では viewBox 幅＝実幅になり（文字が縮小されない）、番号ラベルを使う', () => {
    const layout = computeScatterLayout(measured, 342)!
    expect(layout.svgWidth).toBe(342)
    expect(layout.compact).toBe(true)
    for (const pt of layout.mappedPoints.filter((p) => p.isParetoOptimal)) {
      expect(pt.labelText).toBe(String(pt.paretoNumber))
    }
  })

  it('PC 幅ではモデル名ラベルを使う', () => {
    const layout = computeScatterLayout(measured, SCATTER_COMPACT_BREAKPOINT + 100)!
    expect(layout.compact).toBe(false)
    const pareto = layout.mappedPoints.filter((p) => p.isParetoOptimal)
    for (const pt of pareto) expect(pt.labelText).toBe(pt.row.name)
  })

  it('パレート番号は安い順の 1..n 連番で、一覧と同じ並び', () => {
    const numbers = numberParetoPoints(measured)
    const frontier = measured.filter((p) => p.isParetoOptimal).sort((a, b) => a.row.monthlyJpy - b.row.monthlyJpy)
    expect(frontier.map((p) => numbers.get(p.row.id))).toEqual(frontier.map((_, i) => i + 1))
    expect(measured.filter((p) => !p.isParetoOptimal).every((p) => !numbers.has(p.row.id))).toBe(true)
  })

  it.each([220, 300, 342, 390, 640, 760])('幅 %ipx: 点と目盛りが描画域内、X 目盛りラベルが 48px 以上離れる', (width) => {
    const layout = computeScatterLayout(measured, width)!
    for (const pt of layout.mappedPoints) {
      expect(pt.cx).toBeGreaterThanOrEqual(layout.padLeft)
      expect(pt.cx).toBeLessThanOrEqual(layout.svgWidth - layout.padRight)
      expect(pt.cy).toBeGreaterThanOrEqual(layout.padTop)
      expect(pt.cy).toBeLessThanOrEqual(layout.svgHeight - layout.padBottom)
    }
    for (let i = 1; i < layout.xTicks.length; i++) {
      expect(layout.xTicks[i].pos - layout.xTicks[i - 1].pos).toBeGreaterThanOrEqual(48)
    }
    expect(layout.xTicks.length).toBeGreaterThanOrEqual(2)
  })

  it.each([220, 300, 342, 390, 640, 760])('幅 %ipx: パレート番号ラベルは枠内に収まり互いに重ならない', (width) => {
    const layout = computeScatterLayout(measured, width)!
    const idxs = layout.mappedPoints.map((p, i) => (p.isParetoOptimal ? i : -1)).filter((i) => i >= 0)
    const boxes = idxs.map((i) => labelBox(layout, i))
    for (const b of boxes) {
      expect(b.x1).toBeGreaterThanOrEqual(0)
      expect(b.x2).toBeLessThanOrEqual(layout.svgWidth)
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        const overlap = !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2)
        expect(overlap).toBe(false)
      }
    }
  })

  it.each([342, 640, 760])('幅 %ipx: パレート最適のラベルは他モデルのマーカーに被らない', (width) => {
    const layout = computeScatterLayout(measured, width)!
    layout.mappedPoints.forEach((pt, i) => {
      if (!pt.isParetoOptimal) return
      const box = labelBox(layout, i)
      for (const other of layout.mappedPoints) {
        if (other.row.id === pt.row.id) continue
        const inside =
          other.cx + 4 > box.x1 && other.cx - 4 < box.x2 && other.cy + 4 > box.y1 && other.cy - 4 < box.y2
        expect(inside, `${pt.labelText} が ${other.row.name} に被る`).toBe(false)
      }
    })
  })

  it('フロンティア折れ線は左から右へ進む', () => {
    const layout = computeScatterLayout(measured, 390)!
    const xs = [...layout.frontierPath.matchAll(/[ML] ([\d.]+) /g)].map((m) => Number(m[1]))
    expect(xs.length).toBe(measured.filter((p) => p.isParetoOptimal).length)
    expect([...xs].sort((a, b) => a - b)).toEqual(xs)
  })
})
