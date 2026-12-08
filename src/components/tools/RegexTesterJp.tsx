import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ListChecks,
  Replace,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  DEFAULT_PRESET_ID,
  JP_REGEX_PRESETS,
  MAX_TEST_TEXT_LENGTH,
  SUPPORTED_REGEX_FLAGS,
  escapeJsRegexLiteral,
  evaluateRegex,
  type RegexSafetyWarning,
} from '../../lib/tools/regex-tester-jp'

type ResultTab = 'matches' | 'replace' | 'snippets'

const RESULT_TAB_ORDER: ResultTab[] = ['matches', 'replace', 'snippets']

function warningStyle(severity: RegexSafetyWarning['severity']): string {
  switch (severity) {
    case 'high':
      return 'border-rose-300 bg-rose-50 text-rose-900'
    case 'medium':
      return 'border-amber-300 bg-amber-50 text-amber-900'
    case 'info':
    default:
      return 'border-sky-200 bg-sky-50/80 text-sky-900'
  }
}

export default function RegexTesterJp() {
  const initialPreset =
    JP_REGEX_PRESETS.find((p) => p.id === DEFAULT_PRESET_ID) ??
    JP_REGEX_PRESETS[0]

  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id)
  const [pattern, setPattern] = useState<string>(initialPreset.pattern)
  const [flags, setFlags] = useState<string>(initialPreset.flags)
  const [testText, setTestText] = useState<string>(initialPreset.sampleText)
  const [replacement, setReplacement] = useState<string>(
    initialPreset.sampleReplacement
  )
  const [interpretEscapes, setInterpretEscapes] = useState<boolean>(true)
  const [activeTab, setActiveTab] = useState<ResultTab>('matches')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const tabRefs = useRef<Record<ResultTab, HTMLButtonElement | null>>({
    matches: null,
    replace: null,
    snippets: null,
  })

  const activePreset = useMemo(
    () => JP_REGEX_PRESETS.find((p) => p.id === activePresetId) ?? null,
    [activePresetId]
  )

  const result = useMemo(
    () =>
      evaluateRegex({
        pattern,
        flags,
        testText,
        replacement,
        interpretEscapes,
      }),
    [pattern, flags, testText, replacement, interpretEscapes]
  )

  const hasZeroLengthMatch = useMemo(
    () => result.matches.some((m) => m.isZeroLength),
    [result.matches]
  )

  const applyPreset = (presetId: string) => {
    const found = JP_REGEX_PRESETS.find((p) => p.id === presetId)
    if (!found) return
    setActivePresetId(found.id)
    setPattern(found.pattern)
    setFlags(found.flags)
    setTestText(found.sampleText)
    setReplacement(found.sampleReplacement)
  }

  const toggleFlag = (flagChar: string) => {
    setFlags((prev) =>
      prev.includes(flagChar)
        ? prev.replaceAll(flagChar, '')
        : `${prev}${flagChar}`
    )
  }

  const clearAll = () => {
    setActivePresetId('')
    setPattern('')
    setFlags('g')
    setTestText('')
    setReplacement('')
  }

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    current: ResultTab
  ) => {
    const idx = RESULT_TAB_ORDER.indexOf(current)
    let nextTab: ResultTab | null = null
    if (e.key === 'ArrowRight') {
      nextTab = RESULT_TAB_ORDER[(idx + 1) % RESULT_TAB_ORDER.length]
    } else if (e.key === 'ArrowLeft') {
      nextTab =
        RESULT_TAB_ORDER[
          (idx - 1 + RESULT_TAB_ORDER.length) % RESULT_TAB_ORDER.length
        ]
    } else if (e.key === 'Home') {
      nextTab = RESULT_TAB_ORDER[0]
    } else if (e.key === 'End') {
      nextTab = RESULT_TAB_ORDER[RESULT_TAB_ORDER.length - 1]
    }
    if (nextTab) {
      e.preventDefault()
      setActiveTab(nextTab)
      tabRefs.current[nextTab]?.focus()
    }
  }

  const copyText = async (key: string, value: string) => {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur))
      }, 1800)
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 1. 日本語実務プリセット選択バー（モバイルは横スクロール1行化でFV内に入力欄を確保） */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Sparkles
              className="h-3.5 w-3.5 shrink-0 text-sky-600"
              aria-hidden="true"
            />
            <span>日本の実務プリセット（1クリック投入）</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset(activePresetId || DEFAULT_PRESET_ID)}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700 transition hover:border-sky-400 hover:bg-sky-50"
            >
              サンプル文を再投入
            </button>
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              クリア
            </button>
          </div>
        </div>

        <div
          role="group"
          aria-label="日本語実務プリセット"
          className="mt-2 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:mt-2.5 sm:flex-wrap sm:overflow-visible sm:pb-0"
        >
          {JP_REGEX_PRESETS.map((preset) => {
            const selected =
              activePresetId === preset.id && pattern === preset.pattern
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                aria-pressed={selected}
                className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? 'border-sky-700 bg-sky-700 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700'
                }`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        {activePreset && pattern === activePreset.pattern && (
          <p
            data-testid="regex-preset-note"
            className="mt-2 rounded-lg border border-sky-200/80 bg-white px-3 py-2 text-xs leading-relaxed text-slate-700"
          >
            <strong className="font-semibold text-sky-800">実務ポイント:</strong>{' '}
            {activePreset.note}
          </p>
        )}
      </div>

      {/* 2. 正規表現パターン入力 ＆ フラグ切替 */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="regex-pattern-input"
            className="text-xs font-bold text-slate-800"
          >
            正規表現パターン
          </label>
          <button
            type="button"
            onClick={() =>
              copyText(
                'pattern',
                `/${escapeJsRegexLiteral(pattern)}/${result.normalizedFlags}`
              )
            }
            disabled={!pattern}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copiedKey === 'pattern' ? (
              <>
                <Check
                  className="h-3.5 w-3.5 text-emerald-600"
                  aria-hidden="true"
                />
                コピー完了
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                /パターン/フラグ をコピー
              </>
            )}
          </button>
        </div>

        <div className="flex items-center rounded-xl border border-slate-300 bg-white px-3 py-2 focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-200">
          <span
            className="select-none pr-1.5 font-mono text-base font-bold text-slate-400"
            aria-hidden="true"
          >
            /
          </span>
          <input
            id="regex-pattern-input"
            data-testid="regex-pattern-input"
            type="text"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="例: (?<![A-Za-z0-9])T\\d{13}(?![A-Za-z0-9])"
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <span
            className="select-none pl-1.5 font-mono text-sm font-bold text-sky-700"
            aria-hidden="true"
          >
            /{result.normalizedFlags}
          </span>
        </div>

        {/* フラグ切替ボタン群 */}
        <div
          role="group"
          aria-label="正規表現フラグ切替"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="mr-1 text-xs font-semibold text-slate-600">
            フラグ:
          </span>
          {SUPPORTED_REGEX_FLAGS.map((item) => {
            const active = result.normalizedFlags.includes(item.flag)
            return (
              <button
                key={item.flag}
                type="button"
                onClick={() => toggleFlag(item.flag)}
                aria-pressed={active}
                title={item.description}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        {/* 構文エラー・ReDoS安全ガード停止表示 */}
        {!result.isValid && (
          <div
            role="alert"
            data-testid="regex-error-banner"
            className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1">
                <p className="font-bold">{result.errorHint}</p>
                {result.errorMessage && (
                  <p className="break-all font-mono text-[11px] text-rose-800">
                    {result.errorMessage}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ReDoS・日本語文字範囲の静的診断アラート */}
        {result.warnings.length > 0 && (
          <div data-testid="regex-warnings-list" className="space-y-1.5">
            {result.warnings.map((w) => (
              <div
                key={w.code}
                className={`rounded-xl border px-3.5 py-2 text-xs leading-relaxed ${warningStyle(
                  w.severity
                )}`}
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="font-bold">{w.title}</p>
                    <p className="mt-0.5">{w.detail}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. 検証対象テキスト入力 ＆ リアルタイム色分けハイライト */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="regex-test-text"
              className="text-xs font-bold text-slate-800"
            >
              検証対象テキスト（入力データ送信なし）
            </label>
            <span className="text-[11px] text-slate-500">
              {testText.length.toLocaleString()} 文字
            </span>
          </div>
          <textarea
            id="regex-test-text"
            data-testid="regex-test-text"
            rows={7}
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            placeholder="検証したい文章・請求書テキスト・CSV行・ログを貼り付けてください"
            spellCheck={false}
            className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none"
          />
          {result.truncatedInput && (
            <div
              role="status"
              data-testid="regex-truncated-input-warning"
              className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                aria-hidden="true"
              />
              <span>
                ブラウザ保護のため先頭 {MAX_TEST_TEXT_LENGTH.toLocaleString()}{' '}
                文字のみを評価しています（末尾{' '}
                {result.omittedInputChars.toLocaleString()}{' '}
                文字は検証・置換の対象外です）。
              </span>
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-800">
                一致ハイライトプレビュー
              </span>
              <span
                data-testid="regex-match-count-badge"
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  result.totalMatchCount > 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {result.totalMatchCount} 件一致
                {result.truncatedMatches ? '（上限1,000件で省略）' : ''}
              </span>
            </div>

            <button
              type="button"
              data-testid="copy-extracted-matches-btn"
              onClick={() => copyText('extracted', result.extractedLines)}
              disabled={!result.extractedLines}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {copiedKey === 'extracted' ? (
                <>
                  <Check
                    className="h-3.5 w-3.5 text-emerald-600"
                    aria-hidden="true"
                  />
                  抽出コピー完了
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  一致文字列のみ抽出コピー
                </>
              )}
            </button>
          </div>

          <div
            data-testid="regex-highlight-preview"
            className="min-h-[10.75rem] max-h-64 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all text-slate-800"
          >
            {result.segments.length === 0 ? (
              <span className="text-slate-600">
                検証対象テキストを入力すると一致箇所が色分け表示されます。
              </span>
            ) : (
              result.segments.map((seg, idx) => {
                if (seg.type === 'text') {
                  return <span key={idx}>{seg.text}</span>
                }
                if (seg.type === 'zero-match') {
                  return (
                    <span
                      key={idx}
                      title={`一致 #${(seg.matchIndex ?? 0) + 1}（ゼロ長一致）`}
                      className="mx-0.5 inline-block h-3.5 w-0.5 bg-rose-500 align-middle"
                    />
                  )
                }
                const isEven = (seg.matchIndex ?? 0) % 2 === 0
                return (
                  <mark
                    key={idx}
                    className={`rounded px-0.5 font-semibold text-slate-900 ring-1 ${
                      isEven
                        ? 'bg-amber-200/90 ring-amber-400'
                        : 'bg-sky-200/90 ring-sky-400'
                    }`}
                  >
                    {seg.text}
                  </mark>
                )
              })
            )}
          </div>

          {hasZeroLengthMatch && (
            <p className="text-[11px] text-slate-500">
              <span
                className="mr-1 inline-block h-2.5 w-0.5 bg-rose-500 align-middle"
                aria-hidden="true"
              />
              赤い縦線はゼロ長一致（行頭 <code>^</code>・境界 <code>\b</code>{' '}
              等）の位置を表します。
            </p>
          )}
        </div>
      </div>

      {/* 4. 詳細モード切替タブ（一致・グループ内訳 / 置換シミュレーター / 実装コード出力） */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div
          role="tablist"
          aria-label="検証結果表示切替"
          className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50/70 p-1.5"
        >
          <button
            ref={(el) => {
              tabRefs.current.matches = el
            }}
            id="regex-tab-matches"
            type="button"
            role="tab"
            aria-selected={activeTab === 'matches'}
            aria-controls="regex-panel-matches"
            tabIndex={activeTab === 'matches' ? 0 : -1}
            onClick={() => setActiveTab('matches')}
            onKeyDown={(e) => handleTabKeyDown(e, 'matches')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              activeTab === 'matches'
                ? 'bg-white text-sky-700 shadow-xs ring-1 ring-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
            一致・キャプチャ内訳（{result.totalMatchCount}）
          </button>
          <button
            ref={(el) => {
              tabRefs.current.replace = el
            }}
            id="regex-tab-replace"
            type="button"
            role="tab"
            aria-selected={activeTab === 'replace'}
            aria-controls="regex-panel-replace"
            tabIndex={activeTab === 'replace' ? 0 : -1}
            onClick={() => setActiveTab('replace')}
            onKeyDown={(e) => handleTabKeyDown(e, 'replace')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              activeTab === 'replace'
                ? 'bg-white text-sky-700 shadow-xs ring-1 ring-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Replace className="h-3.5 w-3.5" aria-hidden="true" />
            置換シミュレーター
          </button>
          <button
            ref={(el) => {
              tabRefs.current.snippets = el
            }}
            id="regex-tab-snippets"
            type="button"
            role="tab"
            aria-selected={activeTab === 'snippets'}
            aria-controls="regex-panel-snippets"
            tabIndex={activeTab === 'snippets' ? 0 : -1}
            onClick={() => setActiveTab('snippets')}
            onKeyDown={(e) => handleTabKeyDown(e, 'snippets')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              activeTab === 'snippets'
                ? 'bg-white text-sky-700 shadow-xs ring-1 ring-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            実装コード・関数出力
          </button>
        </div>

        {/* タブ1: 一致・キャプチャ・検査数字内訳 */}
        {activeTab === 'matches' && (
          <div
            id="regex-panel-matches"
            role="tabpanel"
            aria-labelledby="regex-tab-matches"
            data-testid="regex-matches-panel"
            className="p-4"
          >
            {result.matches.length === 0 ? (
              <p className="text-xs text-slate-500">
                現在一致している箇所はありません。パターンまたはフラグを調整してください。
              </p>
            ) : (
              <div
                role="region"
                aria-label="一致箇所の詳細一覧"
                tabIndex={0}
                className="max-h-72 space-y-2 overflow-auto"
              >
                {result.matches.map((m) => {
                  const namedEntries = Object.entries(m.namedGroups)
                  return (
                    <div
                      key={`${m.index}-${m.start}`}
                      className="rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                            #{m.index + 1}
                          </span>
                          <span className="break-all font-mono font-bold text-slate-900">
                            {m.isZeroLength ? '（ゼロ長一致）' : m.matchText}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">
                          {m.line}行 {m.column}文字目（index: {m.start}）
                        </span>
                      </div>

                      {/* キャプチャグループ一覧 */}
                      {(m.captures.length > 0 || namedEntries.length > 0) && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {m.captures.map((cap, cIdx) => (
                            <span
                              key={cIdx}
                              className="break-all rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700"
                            >
                              ${cIdx + 1}: {cap === null ? '(未一致)' : cap}
                            </span>
                          ))}
                          {namedEntries.map(([name, val]) => (
                            <span
                              key={name}
                              className="break-all rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-900"
                            >
                              $&lt;{name}&gt;: {val === null ? '(未一致)' : val}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* 法人番号・インボイス番号 MOD 9 検査用数字の補助判定 */}
                      {m.numberCheck && (
                        <p
                          data-testid="regex-number-check-badge"
                          className={`mt-2 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                            m.numberCheck.validCheckDigit
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                              : 'border-amber-200 bg-amber-50 text-amber-900'
                          }`}
                        >
                          {m.numberCheck.summary}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* タブ2: 置換シミュレーター */}
        {activeTab === 'replace' && (
          <div
            id="regex-panel-replace"
            role="tabpanel"
            aria-labelledby="regex-tab-replace"
            data-testid="regex-replace-panel"
            className="space-y-3 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="regex-replacement-input"
                className="text-xs font-bold text-slate-800"
              >
                置換文字列（$1, $2, $&lt;グループ名&gt;, $&amp; 対応）
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={interpretEscapes}
                  onChange={(e) => setInterpretEscapes(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                \n（改行）・\t（タブ）を展開する
              </label>
            </div>

            <input
              id="regex-replacement-input"
              data-testid="regex-replacement-input"
              type="text"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              placeholder="例: $<prefix>-****-$<last>"
              spellCheck={false}
              autoComplete="off"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none"
            />

            {result.replacementSkippedReason && (
              <div
                role="alert"
                data-testid="regex-replace-disabled-banner"
                className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
              >
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                  aria-hidden="true"
                />
                <span>{result.replacementSkippedReason}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="regex-replace-output"
                  className="text-xs font-bold text-slate-800"
                >
                  置換後プレビュー
                </label>
                <button
                  type="button"
                  data-testid="copy-replaced-output-btn"
                  onClick={() => copyText('replaced', result.replacementOutput)}
                  disabled={
                    Boolean(result.replacementSkippedReason) ||
                    !result.replacementOutput
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {copiedKey === 'replaced' ? (
                    <>
                      <Check
                        className="h-3.5 w-3.5 text-emerald-600"
                        aria-hidden="true"
                      />
                      置換結果コピー完了
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      置換結果をコピー
                    </>
                  )}
                </button>
              </div>
              <textarea
                id="regex-replace-output"
                data-testid="regex-replace-output"
                readOnly
                spellCheck={false}
                rows={5}
                value={result.replacementOutput}
                placeholder={
                  result.replacementSkippedReason
                    ? '置換出力は安全のため停止されています'
                    : ''
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* タブ3: 実装コード・関数スニペット */}
        {activeTab === 'snippets' && (
          <div
            id="regex-panel-snippets"
            role="tabpanel"
            aria-labelledby="regex-tab-snippets"
            data-testid="regex-snippets-panel"
            className="grid gap-3 p-4 md:grid-cols-3"
          >
            {[
              {
                key: 'js',
                title: 'JavaScript / TypeScript',
                code: result.codeSnippets.javascript,
                notes: [] as string[],
              },
              {
                key: 'py',
                title: 'Python (re)',
                code: result.codeSnippets.python,
                notes: result.codeSnippets.pythonNotes,
              },
              {
                key: 'sheet',
                title: 'スプレッドシート関数 (RE2)',
                code: result.codeSnippets.spreadsheet,
                notes: result.codeSnippets.spreadsheetNotes,
              },
            ].map((item) => (
              <div
                key={item.key}
                className="flex min-w-0 flex-col rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    {item.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(item.key, item.code)}
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700"
                  >
                    {copiedKey === item.key ? 'コピー済' : 'コピー'}
                  </button>
                </div>
                <pre
                  role="region"
                  aria-label={`${item.title} のコード`}
                  tabIndex={0}
                  className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-800"
                >
                  {item.code}
                </pre>
                {item.notes.length > 0 && (
                  <ul
                    data-testid={`regex-snippet-notes-${item.key}`}
                    className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-amber-900"
                  >
                    {item.notes.map((note, idx) => (
                      <li
                        key={idx}
                        className="rounded bg-amber-50 px-2 py-1 border border-amber-200/80"
                      >
                        {note}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
