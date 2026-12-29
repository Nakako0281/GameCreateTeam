import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  SAMPLE_DIRTY_TEXT,
  cleanText,
  countInvisibleIssues,
  getPresetOptions,
  type CircledNumberStyle,
  type CleanerOptions,
  type CleanerPreset,
  type HyphenTarget,
  type NewlineStyle,
  type TextIssueSeverity,
  type WaveDashTarget,
  type WidthTarget,
} from '../../lib/tools/text-cleaner'

const PRESET_BUTTONS: { id: CleanerPreset; label: string; hint: string }[] = [
  { id: 'form-csv', label: 'フォーム・CSV提出', hint: '機種依存展開・半角英数・全角カナ・ハイフン統一（人名異体字は保護）' },
  { id: 'standard', label: '不可視・部首のみ', hint: '見た目を変えずゼロ幅文字・康煕部首・NFD濁点のみ安全除去' },
  { id: 'ai-code', label: 'AI・コード前処理', hint: '不可視除去・NBSP・スマート引用符・LF統一' },
  { id: 'inspect-only', label: '検査のみ', hint: '無変換で問題箇所と文字数を可視化' },
]

function severityBadgeClass(severity: TextIssueSeverity): string {
  switch (severity) {
    case 'critical':
      return 'border-rose-300 bg-rose-100 text-rose-900'
    case 'high':
      return 'border-amber-300 bg-amber-100 text-amber-900'
    case 'medium':
      return 'border-violet-300 bg-violet-100 text-violet-900'
    case 'info':
    default:
      return 'border-sky-300 bg-sky-100 text-sky-900'
  }
}

export default function TextCleaner() {
  const [sourceText, setSourceText] = useState('')
  const [options, setOptions] = useState<CleanerOptions>(() =>
    getPresetOptions('form-csv')
  )
  const [metricNewlineMode, setMetricNewlineMode] = useState<NewlineStyle>('preserve')
  const [copied, setCopied] = useState(false)

  const isCustomModified = useMemo(() => {
    const base = getPresetOptions(options.preset)
    return (
      options.fullwidthSpaceToHalfwidth !== base.fullwidthSpaceToHalfwidth ||
      options.waveDashTarget !== base.waveDashTarget ||
      options.alphanumericWidth !== base.alphanumericWidth ||
      options.katakanaWidth !== base.katakanaWidth ||
      options.circledNumberStyle !== base.circledNumberStyle ||
      options.expandPlatformSymbols !== base.expandPlatformSymbols ||
      options.hyphenTarget !== base.hyphenTarget ||
      options.collapseBlankLines !== base.collapseBlankLines ||
      options.newlineStyle !== base.newlineStyle
    )
  }, [options])

  const effectiveOptions = useMemo<CleanerOptions>(() => {
    if (options.preset === 'inspect-only') {
      return { ...options, newlineStyle: metricNewlineMode }
    }
    return options
  }, [options, metricNewlineMode])

  const activeNewlineStyle = effectiveOptions.newlineStyle

  const result = useMemo(
    () => cleanText(sourceText, effectiveOptions),
    [sourceText, effectiveOptions]
  )

  const selectPreset = (preset: CleanerPreset) => {
    const nextOpts = getPresetOptions(preset, {
      convertVariantKanji:
        preset === 'inspect-only' ? false : options.convertVariantKanji,
    })
    setOptions(nextOpts)
    setMetricNewlineMode(nextOpts.newlineStyle)
  }

  const updateOption = <K extends keyof CleanerOptions>(
    key: K,
    value: CleanerOptions[K]
  ) => {
    setOptions((prev) => ({
      ...prev,
      [key]: value,
    }))
  }

  const handleLoadSample = () => {
    setSourceText(SAMPLE_DIRTY_TEXT)
    setCopied(false)
  }

  const handleClear = () => {
    setSourceText('')
    setCopied(false)
  }

  const handleCopy = async () => {
    if (!result.cleanedText) return
    try {
      await navigator.clipboard.writeText(result.cleanedText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // クリップボードAPI制限環境でも例外を投げない
    }
  }

  const activeRuleCount = useMemo(() => {
    const o = options
    return [
      o.normalizeMacNfd,
      o.removeInvisibleControls,
      o.normalizeExoticSpaces,
      o.fullwidthSpaceToHalfwidth,
      o.repairKangxiRadicals,
      o.waveDashTarget !== 'keep',
      o.alphanumericWidth !== 'keep',
      o.katakanaWidth !== 'keep',
      o.circledNumberStyle !== 'keep',
      o.expandPlatformSymbols,
      o.hyphenTarget !== 'keep',
      o.convertVariantKanji,
      o.normalizeSmartQuotes,
      o.trimLineEndSpaces,
      o.collapseBlankLines,
      o.newlineStyle !== 'preserve',
    ].filter(Boolean).length
  }, [options])

  const charDelta =
    result.afterMetrics.graphemes - result.beforeMetrics.graphemes
  const sjisAfterRemainingIssues =
    result.afterMetrics.sjisUnencodableCount + result.afterMetrics.cp932ExtCount
  const remainingInvisible = countInvisibleIssues(result.afterIssueCounts)
  const isInspectOnly = options.preset === 'inspect-only'
  const hasInput = sourceText.length > 0

  return (
    <div className="space-y-4">
      {/* 1. 最上部コンパクトバー：プリセット ＆ サンプル/クリア */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div
          role="group"
          aria-label="用途プリセット"
          className="flex flex-wrap items-center gap-1.5"
        >
          {PRESET_BUTTONS.map((p) => {
            const active = options.preset === p.id && !isCustomModified
            return (
              <button
                key={p.id}
                type="button"
                title={p.hint}
                aria-pressed={active}
                onClick={() => selectPreset(p.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-sky-700 bg-sky-700 text-white shadow-xs'
                    : options.preset === p.id && isCustomModified
                      ? 'border-sky-400 bg-sky-50 text-sky-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-300 hover:bg-sky-50'
                }`}
              >
                {p.label}
                {options.preset === p.id && isCustomModified ? ' (調整中)' : ''}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            サンプル文を試す
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            クリア
          </button>
        </div>
      </div>

      {/* 2. ワンクリック安全トグル行（人名異体字保護・改行基準） */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
        <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
          <input
            type="checkbox"
            checked={options.convertVariantKanji}
            disabled={options.preset === 'inspect-only'}
            onChange={(e) => {
              const checked = e.target.checked
              setOptions((prev) => ({
                ...prev,
                convertVariantKanji: checked,
                stripCjkIvs: checked,
              }))
            }}
            className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
          />
          <span>
            人名・旧字異体字も新字体へ変換（&#x9AD9;&rarr;&#x9AD8;・&#xFA11;&rarr;&#x5D0E;・IVS除去）
          </span>
        </label>

        <div className="flex items-center gap-2 text-slate-600">
          <span className="font-semibold">改行バイト基準:</span>
          <div role="group" aria-label="改行バイト基準" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {(
              [
                { id: 'preserve', label: '原文' },
                { id: 'lf', label: 'LF' },
                { id: 'crlf', label: 'CRLF' },
              ] as const
            ).map((nl) => (
              <button
                key={nl.id}
                type="button"
                aria-pressed={activeNewlineStyle === nl.id}
                onClick={() => {
                  setMetricNewlineMode(nl.id)
                  if (options.preset !== 'inspect-only') {
                    updateOption('newlineStyle', nl.id)
                  }
                }}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                  activeNewlineStyle === nl.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {nl.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 3. 左右2カラム主作業エリア */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="text-cleaner-input"
              className="whitespace-nowrap text-xs font-bold text-slate-800"
            >
              1. 検査・整形するテキスト
            </label>
            <span className="whitespace-nowrap text-[11px] text-slate-500">
              入力データ送信なし
            </span>
          </div>
          <textarea
            id="text-cleaner-input"
            rows={6}
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="PDFやWeb・AIからコピーした文章をそのまま貼り付けてください。見えないゼロ幅文字・康煕部首・機種依存文字を即時検査します。"
            className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 shadow-2xs transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 focus:outline-none"
          />
        </div>

        <div className="flex flex-col">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="text-cleaner-output"
              className="text-xs font-bold text-slate-800"
            >
              2. クレンジング結果
            </label>
            <div className="flex items-center gap-2">
              <span
                data-testid="cleaner-change-summary"
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  result.summary.totalReplacements > 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {isInspectOnly
                  ? '検査のみ（変換なし）'
                  : `${result.summary.totalReplacements}箇所を修正`}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!result.cleanedText}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    コピー済み
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    結果をコピー
                  </>
                )}
              </button>
            </div>
          </div>
          <textarea
            id="text-cleaner-output"
            rows={6}
            readOnly
            value={result.cleanedText}
            placeholder="整形後のテキストがここに表示されます。"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/60 p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-sky-500 focus:outline-none"
          />
        </div>
      </div>

      {/* 3.5 Before -> After 変換・除去内訳ストリップ */}
      {hasInput && (result.changeItems.length > 0 || result.afterIssueCounts.variantKanji > 0) && (
        <div
          data-testid="cleaner-change-list"
          className="flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3 py-2 text-[11px]"
        >
          <span className="font-bold text-emerald-900">
            {result.changeItems.length > 0 ? '変更内訳:' : '保護対象:'}
          </span>
          {result.changeItems.map((item, idx) => (
            <span
              key={`${item.category}-${item.beforeLabel}-${idx}`}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-0.5 font-mono text-slate-800 shadow-2xs"
            >
              <span className="font-semibold text-rose-700">{item.beforeLabel}</span>
              <span className="text-slate-500">&rarr;</span>
              <span className="font-semibold text-emerald-700">{item.afterLabel}</span>
              {item.count > 1 && (
                <span className="text-[10px] text-slate-500">&times;{item.count}</span>
              )}
            </span>
          ))}
          {!options.convertVariantKanji && result.afterIssueCounts.variantKanji > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-900">
              保護維持: 人名・旧字異体字 {result.afterIssueCounts.variantKanji}件
            </span>
          )}
        </div>
      )}

      {/* 4. スリム文字数・バイト数ストリップ */}
      <div data-testid="cleaner-metrics-strip" className="space-y-1.5">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">
              見た目文字数（書記素）
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-bold text-slate-900 tabular-nums">
              <span className="text-lg">
                {result.afterMetrics.graphemes.toLocaleString('ja-JP')}
              </span>
              <span className="text-xs font-normal text-slate-500">文字</span>
              {charDelta !== 0 && (
                <span className="text-[11px] font-semibold text-sky-700">
                  ({charDelta > 0 ? `+${charDelta}` : charDelta})
                </span>
              )}
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">
              空白・改行除外
            </div>
            <div className="mt-0.5 flex items-baseline gap-1 font-bold text-slate-900 tabular-nums">
              <span className="text-lg">
                {result.afterMetrics.graphemesNoWhitespace.toLocaleString('ja-JP')}
              </span>
              <span className="text-xs font-normal text-slate-500">文字</span>
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">
              Shift_JIS (CP932)
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 font-bold text-slate-900 tabular-nums">
              <span className="inline-flex items-baseline gap-1">
                <span className="text-lg">
                  {result.afterMetrics.sjisBytes.toLocaleString('ja-JP')}
                </span>
                <span className="text-xs font-normal text-slate-500">B</span>
              </span>
              {hasInput && (
                <span
                  data-testid="cleaner-sjis-badge"
                  className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    result.afterMetrics.sjisUnencodableCount > 0
                      ? 'bg-rose-100 text-rose-800'
                      : result.afterMetrics.cp932ExtCount > 0
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {result.afterMetrics.sjisUnencodableCount > 0
                    ? `SJIS不可 ${result.afterMetrics.sjisUnencodableCount}字`
                    : result.afterMetrics.cp932ExtCount > 0
                      ? `機種依存 ${result.afterMetrics.cp932ExtCount}字`
                      : 'SJIS適合'}
                </span>
              )}
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">
              UTF-8 バイト / 行数
            </div>
            <div className="mt-0.5 flex items-baseline gap-1 font-bold text-slate-900 tabular-nums">
              <span className="text-lg">
                {result.afterMetrics.utf8Bytes.toLocaleString('ja-JP')}
              </span>
              <span className="text-xs font-normal text-slate-500">
                B / {result.afterMetrics.lines}行
              </span>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 tabular-nums">
          コードポイント数: {result.afterMetrics.codePoints.toLocaleString('ja-JP')} /
          UTF-16 (.length): {result.afterMetrics.utf16Units.toLocaleString('ja-JP')} /
          全角換算: {result.afterMetrics.zenkakuCount.toLocaleString('ja-JP')}字 /
          400字原稿用紙: {result.afterMetrics.manuscript400Pages}枚（段落 {result.afterMetrics.paragraphs}）
        </p>
      </div>

      {/* 5. X線（レントゲン）検査パネル */}
      <div
        data-testid="cleaner-xray-panel"
        className="rounded-xl border border-slate-200 bg-white p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Eye className="h-4 w-4 text-sky-700" />
            <span>X線（レントゲン）文字検査</span>
          </div>

          <div
            data-testid="cleaner-after-status"
            className="flex flex-wrap items-center gap-1.5 text-[11px]"
          >
            {!hasInput ? (
              <span className="text-slate-500">
                テキストを入力すると不可視文字・康煕部首・機種依存文字を自動可視化します
              </span>
            ) : result.beforeIssueCounts.total === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                問題となる不可視文字・機種依存文字は検出されませんでした
              </span>
            ) : (
              <>
                {isInspectOnly && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                    <Eye className="h-3.5 w-3.5" />
                    検査のみ: 出力は入力のままです
                  </span>
                )}
                {remainingInvisible.dangerous > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-900">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    出力に危険制御文字 {remainingInvisible.dangerous}件残存
                  </span>
                )}
                {remainingInvisible.hidden > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    出力にゼロ幅・特殊空白 {remainingInvisible.hidden}件残存
                  </span>
                )}
                {remainingInvisible.dangerous + remainingInvisible.hidden === 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    出力の不可視・危険文字 0件
                  </span>
                )}
                {sjisAfterRemainingIssues > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    出力にSJIS外・機種依存文字 {sjisAfterRemainingIssues}件残存
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {hasInput && result.beforeIssueCounts.total > 0 && (
          <div className="mt-3 space-y-2.5">
            {/* 検出カテゴリ別ピルサマリ */}
            <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
              {result.beforeIssueCounts.bidiControl + result.beforeIssueCounts.promptTag > 0 && (
                <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-bold text-rose-900">
                  危険制御・隠しタグ: {result.beforeIssueCounts.bidiControl + result.beforeIssueCounts.promptTag}件
                </span>
              )}
              {result.beforeIssueCounts.zeroWidth + result.beforeIssueCounts.controlChar + result.beforeIssueCounts.exoticSpace > 0 && (
                <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
                  ゼロ幅・特殊空白: {result.beforeIssueCounts.zeroWidth + result.beforeIssueCounts.controlChar + result.beforeIssueCounts.exoticSpace}件
                </span>
              )}
              {result.beforeIssueCounts.kangxiRadical + result.beforeIssueCounts.cjkRadical > 0 && (
                <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
                  康煕部首・部首補助: {result.beforeIssueCounts.kangxiRadical + result.beforeIssueCounts.cjkRadical}件
                </span>
              )}
              {result.beforeIssueCounts.cp932Ext + result.beforeIssueCounts.sjisUnencodable > 0 && (
                <span className="rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 font-semibold text-violet-900">
                  機種依存・SJIS不可: {result.beforeIssueCounts.cp932Ext + result.beforeIssueCounts.sjisUnencodable}件
                </span>
              )}
              {result.beforeIssueCounts.variantKanji > 0 && (
                <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-900">
                  人名・異体字: {result.beforeIssueCounts.variantKanji}件
                </span>
              )}
              {result.beforeIssueCounts.hyphenVariant + result.beforeIssueCounts.waveDashVariant > 0 && (
                <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-900">
                  ハイフン・波ダッシュ揺れ: {result.beforeIssueCounts.hyphenVariant + result.beforeIssueCounts.waveDashVariant}件
                </span>
              )}
            </div>

            {/* インライン色分けプレビュー */}
            <div
              data-testid="cleaner-xray-preview"
              className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-slate-800"
            >
              {result.xraySegments.map((seg, idx) =>
                seg.kind === 'plain' ? (
                  <span key={idx}>{seg.text}</span>
                ) : (
                  <span
                    key={idx}
                    title={`${seg.line}行${seg.column}列目 (${seg.codePoint}): ${seg.actionLabel}`}
                    className={`mx-0.5 inline-flex items-center rounded border px-1 py-0 text-[10px] font-bold align-baseline ${severityBadgeClass(seg.severity)}`}
                  >
                    {seg.badgeLabel}
                  </span>
                )
              )}
              {result.xrayTruncated && (
                <div className="mt-2 text-[11px] font-sans text-slate-500">
                  ※ 長文のためプレビュー表示は先頭20,000文字に制限しています（件数カウントと変換出力は全文を処理しています）。
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 6. 詳細ルール調整（折りたたみ） */}
      <details className="group rounded-xl border border-slate-200 bg-slate-50/50">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-slate-800">
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
            詳細ルール調整（{activeRuleCount}項目ON）
          </span>
          <span className="text-[11px] font-normal text-slate-500 group-open:hidden">
            開く
          </span>
          <span className="hidden text-[11px] font-normal text-slate-500 group-open:inline">
            閉じる
          </span>
        </summary>

        <div className="grid gap-3 border-t border-slate-200 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1 font-medium text-slate-700">
            <span>丸数字の変換形式</span>
            <select
              value={options.circledNumberStyle}
              disabled={options.preset === 'inspect-only'}
              onChange={(e) =>
                updateOption(
                  'circledNumberStyle',
                  e.target.value as CircledNumberStyle
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              <option value="keep">変換せず警告のみ</option>
              <option value="paren">(1) 形式に展開</option>
              <option value="bracket">[1] 形式に展開</option>
              <option value="dot">1. 形式に展開</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-medium text-slate-700">
            <span>英数字の全角・半角</span>
            <select
              value={options.alphanumericWidth}
              disabled={options.preset === 'inspect-only'}
              onChange={(e) =>
                updateOption('alphanumericWidth', e.target.value as WidthTarget)
              }
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              <option value="keep">そのまま維持</option>
              <option value="halfwidth">半角に統一（A-Z, 0-9）</option>
              <option value="fullwidth">全角に統一（Ａ-Ｚ, ０-９）</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-medium text-slate-700">
            <span>カタカナの全角・半角</span>
            <select
              value={options.katakanaWidth}
              disabled={options.preset === 'inspect-only'}
              onChange={(e) =>
                updateOption('katakanaWidth', e.target.value as WidthTarget)
              }
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              <option value="keep">そのまま維持</option>
              <option value="fullwidth">全角カナへ統一（濁点結合）</option>
              <option value="halfwidth">半角カナへ変換</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-medium text-slate-700">
            <span>波ダッシュ・全角チルダ</span>
            <select
              value={options.waveDashTarget}
              disabled={options.preset === 'inspect-only'}
              onChange={(e) =>
                updateOption('waveDashTarget', e.target.value as WaveDashTarget)
              }
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              <option value="keep">そのまま維持</option>
              <option value="u301c">Unicode波ダッシュ（U+301C）へ統一</option>
              <option value="uff5e">Windows全角チルダ（U+FF5E）へ統一</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-medium text-slate-700">
            <span>ハイフン・マイナス記号</span>
            <select
              value={options.hyphenTarget}
              disabled={options.preset === 'inspect-only'}
              onChange={(e) =>
                updateOption('hyphenTarget', e.target.value as HyphenTarget)
              }
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              <option value="keep">そのまま維持</option>
              <option value="ascii-hyphen">半角ハイフン（-）へ統一（長音符保護）</option>
            </select>
          </label>

          <div className="flex flex-col justify-center gap-1.5 font-medium text-slate-700">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={options.expandPlatformSymbols}
                disabled={options.preset === 'inspect-only'}
                onChange={(e) =>
                  updateOption('expandPlatformSymbols', e.target.checked)
                }
                className="rounded border-slate-300 text-sky-600"
              />
              <span>合略字・元号・単位を展開（&#x3231;&rarr;(株) 等）</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={options.fullwidthSpaceToHalfwidth}
                disabled={options.preset === 'inspect-only'}
                onChange={(e) =>
                  updateOption('fullwidthSpaceToHalfwidth', e.target.checked)
                }
                className="rounded border-slate-300 text-sky-600"
              />
              <span>全角スペース（U+3000）も半角化</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={options.collapseBlankLines}
                disabled={options.preset === 'inspect-only'}
                onChange={(e) =>
                  updateOption('collapseBlankLines', e.target.checked)
                }
                className="rounded border-slate-300 text-sky-600"
              />
              <span>3行以上の連続空行を圧縮</span>
            </label>
          </div>
        </div>
      </details>
    </div>
  )
}
