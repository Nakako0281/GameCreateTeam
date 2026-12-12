import type { BenchmarkChartPoint } from './llm-cost'

/**
 * LLM 料金 × 性能 散布図のレイアウト計算（純粋関数・#90 スライス2）。
 *
 * 以前は viewBox 640px 固定で描画し、スマホ（約340px幅）では文字が実寸 6px 前後まで
 * 縮んで読めなかった。表示枠の実幅をそのまま viewBox 幅に使うことで、文字は常に
 * 指定サイズ（11px）で描かれる。幅が狭いときはモデル名の代わりにパレート最適の
 * 通し番号を描き、下の一覧と番号で対応させる。
 */

export const SCATTER_DEFAULT_WIDTH = 640
export const SCATTER_MIN_WIDTH = 220
export const SCATTER_MAX_WIDTH = 760
/** この幅未満ではモデル名の代わりに番号ラベルを使う */
export const SCATTER_COMPACT_BREAKPOINT = 520
/** X 軸目盛りラベル同士の最小間隔（px） */
const MIN_X_TICK_GAP = 48

export interface ScatterTick {
  value: number
  pos: number
  label: string
}

export interface ScatterMappedPoint extends BenchmarkChartPoint {
  cx: number
  cy: number
  /** パレート最適モデルの通し番号（安い順・1始まり）。最適でなければ null */
  paretoNumber: number | null
  /** 図中に描くラベル文字列（compact 時は番号、通常時はモデル名） */
  labelText: string
  labelX: number
  labelY: number
  labelAnchor: 'start' | 'middle' | 'end'
}

export interface ScatterLayout {
  svgWidth: number
  svgHeight: number
  padLeft: number
  padRight: number
  padTop: number
  padBottom: number
  plotW: number
  plotH: number
  compact: boolean
  xAxisTitle: string
  xTicks: ScatterTick[]
  yTicks: ScatterTick[]
  mappedPoints: ScatterMappedPoint[]
  frontierPath: string
}

export function formatCompactJpy(jpy: number): string {
  const rounded = Math.round(jpy)
  if (rounded >= 10000) {
    const man = rounded / 10000
    return `${man >= 10 ? Math.round(man) : Number(man.toFixed(1))}万円`
  }
  return `${rounded.toLocaleString('ja-JP')}円`
}

/** 表示枠の実幅（px）を描画幅へ丸める。未計測（0 以下・非数）は既定幅。 */
export function resolveScatterWidth(containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return SCATTER_DEFAULT_WIDTH
  return Math.round(Math.min(SCATTER_MAX_WIDTH, Math.max(SCATTER_MIN_WIDTH, containerWidth)))
}

/** 文字幅の概算（全角は約 1em、半角は約 0.6em） */
export function estimateLabelWidth(text: string, fontSize = 11): number {
  let width = 0
  for (const ch of text) {
    width += /[\u0000-ÿ]/.test(ch) ? fontSize * 0.62 : fontSize
  }
  return width + 8
}

/** パレート最適モデルへ安い順の通し番号を振る（下の一覧と図中の番号を一致させる） */
export function numberParetoPoints(points: BenchmarkChartPoint[]): Map<string, number> {
  const numbers = new Map<string, number>()
  points
    .filter((p) => p.isParetoOptimal)
    .slice()
    .sort((a, b) => a.row.monthlyJpy - b.row.monthlyJpy)
    .forEach((p, idx) => numbers.set(p.row.id, idx + 1))
  return numbers
}

/** 目盛りラベルが重ならないよう間引く（両端を優先して残す） */
function thinTicks(ticks: ScatterTick[], minGap: number): ScatterTick[] {
  if (ticks.length <= 2) return ticks
  const kept: ScatterTick[] = [ticks[0]]
  for (let i = 1; i < ticks.length; i++) {
    const last = kept[kept.length - 1]
    const isLast = i === ticks.length - 1
    if (ticks[i].pos - last.pos >= minGap) {
      kept.push(ticks[i])
    } else if (isLast && kept.length > 1) {
      kept[kept.length - 1] = ticks[i]
    }
  }
  return kept
}

export function computeScatterLayout(
  points: BenchmarkChartPoint[],
  containerWidth: number,
  selectedId: string | null = null
): ScatterLayout | null {
  if (points.length === 0) return null

  const svgWidth = resolveScatterWidth(containerWidth)
  const compact = svgWidth < SCATTER_COMPACT_BREAKPOINT
  const svgHeight = compact ? Math.round(Math.max(260, svgWidth * 0.82)) : 330
  const padLeft = compact ? 40 : 52
  const padRight = compact ? 14 : 24
  const padTop = compact ? 16 : 22
  const padBottom = compact ? 42 : 46
  const plotW = svgWidth - padLeft - padRight
  const plotH = svgHeight - padTop - padBottom

  const logValues = points.map((p) => Math.log10(Math.max(1, p.row.monthlyJpy)))
  const minLogRaw = Math.min(...logValues)
  const maxLogRaw = Math.max(...logValues)
  const logSpan = Math.max(0.6, maxLogRaw - minLogRaw)
  const minLog = minLogRaw - logSpan * 0.08
  const maxLog = maxLogRaw + logSpan * 0.08

  const scores = points.map((p) => p.score)
  const minScore = Math.max(30, Math.floor((Math.min(...scores) - 6) / 10) * 10)
  const maxScore = 100

  const toX = (jpy: number) => {
    const lv = Math.log10(Math.max(1, jpy))
    return padLeft + ((lv - minLog) / (maxLog - minLog)) * plotW
  }
  const toY = (score: number) => padTop + ((maxScore - score) / (maxScore - minScore)) * plotH

  let xTicks: ScatterTick[] = []
  for (let p = Math.floor(minLogRaw); p <= Math.ceil(maxLogRaw); p++) {
    const val = Math.pow(10, p)
    const x = toX(val)
    if (x >= padLeft - 6 && x <= svgWidth - padRight + 6) {
      xTicks.push({ value: val, pos: x, label: formatCompactJpy(val) })
    }
  }
  if (xTicks.length < 2) {
    const minJpy = Math.max(1, Math.min(...points.map((p) => p.row.monthlyJpy)))
    const maxJpy = Math.max(minJpy + 10, Math.max(...points.map((p) => p.row.monthlyJpy)))
    xTicks = [
      { value: minJpy, pos: toX(minJpy), label: formatCompactJpy(minJpy) },
      { value: maxJpy, pos: toX(maxJpy), label: formatCompactJpy(maxJpy) },
    ]
  }
  xTicks = thinTicks(xTicks, MIN_X_TICK_GAP)

  const yTicks: ScatterTick[] = []
  const yStep = compact && maxScore - minScore > 50 ? 20 : 10
  for (let s = maxScore; s >= minScore; s -= yStep) {
    yTicks.unshift({ value: s, pos: toY(s), label: String(s) })
  }

  const paretoNumbers = numberParetoPoints(points)

  // ラベル配置: パレート最適 → 選択中の順に、枠外・衝突しない候補位置を貪欲に選ぶ
  const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  // 他モデルのマーカーにも文字を被せない（自分のマーカーは候補位置が離れているため対象外）
  const MARKER_R = 7
  const markerBoxes = points.map((p) => {
    const mx = toX(p.row.monthlyJpy)
    const my = toY(p.score)
    return { id: p.row.id, x1: mx - MARKER_R, y1: my - MARKER_R, x2: mx + MARKER_R, y2: my + MARKER_R }
  })
  const order = points
    .map((pt, index) => ({ pt, index }))
    .sort((a, b) => Number(b.pt.isParetoOptimal) - Number(a.pt.isParetoOptimal))

  const placed = new Map<number, ScatterMappedPoint>()
  for (const { pt, index } of order) {
    const cx = toX(pt.row.monthlyJpy)
    const cy = toY(pt.score)
    const paretoNumber = paretoNumbers.get(pt.row.id) ?? null
    const labelText = compact && paretoNumber !== null ? String(paretoNumber) : pt.row.name
    const labelW = estimateLabelWidth(labelText)
    const labelH = 14
    const gap = compact ? 8 : 10
    const preferLeft = cx > svgWidth - padRight - labelW - 14
    const side = preferLeft ? -gap : gap
    const sideAnchor: 'start' | 'end' = preferLeft ? 'end' : 'start'
    const otherAnchor: 'start' | 'end' = preferLeft ? 'start' : 'end'
    const candidates: Array<{ dx: number; dy: number; anchor: 'start' | 'middle' | 'end' }> = [
      { dx: side, dy: -6, anchor: sideAnchor },
      { dx: side, dy: 14, anchor: sideAnchor },
      { dx: -side, dy: -6, anchor: otherAnchor },
      { dx: 0, dy: -12, anchor: 'middle' },
      { dx: 0, dy: 20, anchor: 'middle' },
      { dx: -side, dy: 14, anchor: otherAnchor },
      { dx: side, dy: -18, anchor: sideAnchor },
      { dx: -side, dy: -18, anchor: otherAnchor },
      { dx: side, dy: 26, anchor: sideAnchor },
      { dx: -side, dy: 26, anchor: otherAnchor },
    ]

    // 各候補の「重なり度合い」を数え、0 の候補が無ければ最小の候補を採る
    // （先頭候補へ無条件に戻すと、混み合う右上でラベル同士が重なるため）
    let best: { cand: (typeof candidates)[number]; box: { x1: number; y1: number; x2: number; y2: number }; penalty: number } | null = null
    for (const cand of candidates) {
      const lx = cx + cand.dx
      const ly = cy + cand.dy
      const x1 = cand.anchor === 'end' ? lx - labelW : cand.anchor === 'middle' ? lx - labelW / 2 : lx
      const box = { x1, y1: ly - labelH + 3, x2: x1 + labelW, y2: ly + 3 }
      const hits = (b: { x1: number; y1: number; x2: number; y2: number }) =>
        !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
      const outOfBounds =
        box.x1 < padLeft + 2 || box.x2 > svgWidth - 2 || box.y1 < 2 || box.y2 > svgHeight - padBottom - 2
      const penalty =
        (outOfBounds ? 100 : 0) +
        placedBoxes.filter(hits).length * 10 +
        markerBoxes.filter((m) => m.id !== pt.row.id && hits(m)).length
      if (!best || penalty < best.penalty) best = { cand, box, penalty }
      if (penalty === 0) break
    }

    const chosen = best!.cand
    if (pt.isParetoOptimal || pt.row.id === selectedId) placedBoxes.push(best!.box)

    placed.set(index, {
      ...pt,
      cx,
      cy,
      paretoNumber,
      labelText,
      labelX: cx + chosen.dx,
      labelY: cy + chosen.dy,
      labelAnchor: chosen.anchor,
    })
  }

  const mappedPoints = points.map((_, index) => placed.get(index) as ScatterMappedPoint)

  const frontierPath = mappedPoints
    .filter((p) => p.isParetoOptimal)
    .sort((a, b) => a.cx - b.cx)
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.cx.toFixed(1)} ${p.cy.toFixed(1)}`)
    .join(' ')

  return {
    svgWidth,
    svgHeight,
    padLeft,
    padRight,
    padTop,
    padBottom,
    plotW,
    plotH,
    compact,
    xAxisTitle: compact
      ? '月額目安（円・対数／左ほど安い）'
      : 'あなたの試算条件での月額目安（円・対数スケール／左ほど安価）',
    xTicks,
    yTicks,
    mappedPoints,
    frontierPath,
  }
}
