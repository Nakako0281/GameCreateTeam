import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  DEFAULT_MASK_OPTIONS,
  maskPiiText,
  parseStoredCustomTerms,
  restoreMaskedText,
  serializeCustomTerms,
  splitCustomTermInput,
  type MaskOptions,
  type PiiCategory,
} from '../../lib/tools/pii-masker'

const STORAGE_KEY_CUSTOM_TERMS = 'temotobox.ai-pii-masker.custom-terms.v1'
const LEGACY_STORAGE_KEY_CUSTOM_TERMS = 'localbox.ai-pii-masker.custom-terms.v1'

const SAMPLE_BUSINESS_TEXT = `お疲れ様です。株式会社サンプル商事の佐藤太郎様（sato.taro@example.co.jp / 090-1234-5678 / 〒100-0001）から、新サーバー 192.168.10.25 への接続エラーについて問い合わせがありました。
顧客番号 1234-5678-9012 のログを確認したところ、以下のテスト用キーが出力されていたため原因を整理して回答文を作成してください。
Authorization: Bearer test_bearer_token_sample_1234567890
API_KEY=sk-proj-example1234567890abcdef`

const CATEGORY_LABELS: { key: keyof Omit<MaskOptions, 'customTerms'>; label: string }[] = [
  { key: 'apiKey', label: 'APIキー・秘密鍵' },
  { key: 'email', label: 'メールアドレス' },
  { key: 'phone', label: '電話番号' },
  { key: 'creditCard', label: 'カード番号' },
  { key: 'myNumber', label: '12桁番号' },
  { key: 'postalCode', label: '郵便番号' },
  { key: 'ipv4', label: 'IPv4アドレス' },
  { key: 'organization', label: '法人名' },
  { key: 'personName', label: '氏名（敬称・文脈）' },
]

const CATEGORY_BADGE_NAME: Record<PiiCategory, string> = {
  apiKey: '秘密情報',
  email: 'メール',
  phone: '電話',
  postalCode: '郵便番号',
  ipv4: 'IP',
  creditCard: 'カード',
  myNumber: '12桁ID',
  organization: '法人名',
  personName: '氏名',
  custom: 'カスタム',
}

export default function AiPiiMasker() {
  const [sourceText, setSourceText] = useState('')
  const [aiResponseText, setAiResponseText] = useState('')
  const [options, setOptions] = useState<MaskOptions>(DEFAULT_MASK_OPTIONS)
  const [customTerms, setCustomTerms] = useState<string[]>([])
  const [customTermDraft, setCustomTermDraft] = useState('')
  const [customTermError, setCustomTermError] = useState<string | null>(null)
  const [rememberCustomTerms, setRememberCustomTerms] = useState(false)
  const [copiedKey, setCopiedKey] = useState<'masked' | 'restored' | null>(null)
  const isComposingRef = useRef(false)
  const hasLoadedStorageRef = useRef(false)

  useEffect(() => {
    try {
      const saved =
        window.localStorage.getItem(STORAGE_KEY_CUSTOM_TERMS) ??
        window.localStorage.getItem(LEGACY_STORAGE_KEY_CUSTOM_TERMS)
      if (saved !== null) {
        const restored = parseStoredCustomTerms(saved)
        if (restored.length > 0) {
          setCustomTerms(restored)
          setRememberCustomTerms(true)
        }
      }
    } catch {
      // localStorage無効環境では無視
    } finally {
      hasLoadedStorageRef.current = true
    }
  }, [])

  useEffect(() => {
    if (!hasLoadedStorageRef.current) return
    try {
      if (rememberCustomTerms) {
        window.localStorage.setItem(
          STORAGE_KEY_CUSTOM_TERMS,
          serializeCustomTerms(customTerms)
        )
        window.localStorage.removeItem(LEGACY_STORAGE_KEY_CUSTOM_TERMS)
      } else {
        window.localStorage.removeItem(STORAGE_KEY_CUSTOM_TERMS)
        window.localStorage.removeItem(LEGACY_STORAGE_KEY_CUSTOM_TERMS)
      }
    } catch {
      // ignore storage errors
    }
  }, [rememberCustomTerms, customTerms])

  const draftSplit = useMemo(
    () => splitCustomTermInput(customTermDraft),
    [customTermDraft]
  )

  const effectiveCustomTerms = useMemo(() => {
    const merged = [...customTerms]
    for (const term of draftSplit.validTerms) {
      if (!merged.includes(term)) {
        merged.push(term)
      }
    }
    return merged
  }, [customTerms, draftSplit.validTerms])

  const maskResult = useMemo(() => {
    return maskPiiText(sourceText, {
      ...options,
      customTerms: effectiveCustomTerms,
    })
  }, [sourceText, options, effectiveCustomTerms])

  const customMatchCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const entry of maskResult.entries) {
      if (entry.category === 'custom') {
        map.set(entry.original, entry.count)
      }
    }
    return map
  }, [maskResult.entries])

  const restoreResult = useMemo(() => {
    return restoreMaskedText(aiResponseText, maskResult.entries)
  }, [aiResponseText, maskResult.entries])

  const activeCategoryCount = useMemo(
    () => CATEGORY_LABELS.filter((item) => options[item.key]).length,
    [options]
  )

  const toggleOption = (key: keyof Omit<MaskOptions, 'customTerms'>) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const commitCustomTerms = (rawInput: string) => {
    const { validTerms, shortTerms } = splitCustomTermInput(rawInput)
    if (validTerms.length === 0 && shortTerms.length === 0) {
      setCustomTermDraft('')
      setCustomTermError(null)
      return
    }

    if (validTerms.length > 0) {
      setCustomTerms((prev) => {
        const next = [...prev]
        for (const term of validTerms) {
          if (!next.includes(term)) {
            next.push(term)
          }
        }
        return next
      })
    }

    if (shortTerms.length > 0) {
      const quoted = shortTerms.map((s) => `「${s}」`).join('')
      const sample = shortTerms[0]
      setCustomTermDraft(shortTerms.join('、'))
      setCustomTermError(
        `${quoted}は1文字のため登録できません。文中の誤置換を防ぐため2文字以上で指定してください（例: ${sample}様、${sample}社）。`
      )
    } else {
      setCustomTermDraft('')
      setCustomTermError(null)
    }
  }

  const handleCustomInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    if (
      e.nativeEvent.isComposing ||
      isComposingRef.current ||
      e.keyCode === 229
    ) {
      return
    }
    e.preventDefault()
    commitCustomTerms(customTermDraft)
  }

  const handleCustomInputPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text') || ''
    if (!/[\r\n,\t、，]/.test(pasted)) return
    e.preventDefault()
    const combined = customTermDraft ? `${customTermDraft}\n${pasted}` : pasted
    commitCustomTerms(combined)
  }

  const removeCustomTerm = (targetTerm: string) => {
    setCustomTerms((prev) => prev.filter((t) => t !== targetTerm))
  }

  const clearAllCustomTerms = () => {
    setCustomTerms([])
    setCustomTermDraft('')
    setCustomTermError(null)
  }

  const handleCopy = async (value: string, target: 'masked' | 'restored') => {
    if (!value) return
    if (
      target === 'masked' &&
      draftSplit.validTerms.length > 0 &&
      draftSplit.shortTerms.length === 0
    ) {
      commitCustomTerms(customTermDraft)
    }
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(target)
      window.setTimeout(() => setCopiedKey(null), 2000)
    } catch {
      // クリップボードAPI不可環境でもエラーを投げない
    }
  }

  const handleLoadSample = () => {
    setSourceText(SAMPLE_BUSINESS_TEXT)
    setAiResponseText(
      `[ORG_1]の[PERSON_1]宛ての返信案です。\nご連絡先（[EMAIL_1] / [TEL_1]）および端末 [IP_1] での事象を確認いたしました。漏洩したキー（[SECRET_2]）は直ちに無効化してください。`
    )
  }

  const handleClearAll = () => {
    setSourceText('')
    setAiResponseText('')
  }

  return (
    <div className="space-y-5">
      {/* コンパクトアクションバー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <span
          data-testid="pii-replacement-count"
          className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold tabular-nums text-slate-700"
        >
          <KeyRound className="h-3.5 w-3.5 text-sky-700" />
          置換 {maskResult.totalReplacements} 箇所 / 辞書 {maskResult.entries.length} 件
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            サンプル文を試す
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            すべて消去
          </button>
        </div>
      </div>

      {/* Step 1: 元の文章 ⇔ マスク済み */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <label
            htmlFor="pii-source-textarea"
            className="block text-xs font-bold text-slate-800"
          >
            1. 元の文章を貼り付け
          </label>
          <textarea
            id="pii-source-textarea"
            rows={7}
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="社外秘メール、問い合わせ文、エラーログなどを貼り付けてください..."
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="pii-masked-textarea"
              className="text-xs font-bold text-slate-800"
            >
              2. AI貼り付け用（マスク済み）
            </label>
            <button
              type="button"
              onClick={() => handleCopy(maskResult.maskedText, 'masked')}
              disabled={!maskResult.maskedText}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {copiedKey === 'masked' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  コピー完了
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  コピー
                </>
              )}
            </button>
          </div>
          <textarea
            id="pii-masked-textarea"
            rows={7}
            readOnly
            value={maskResult.maskedText}
            placeholder="ここに [EMAIL_1] や [TEL_1] へ置換された文章が表示されます..."
            className="mt-1.5 w-full rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 font-mono text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <div
            data-testid="pii-manual-review-notice"
            role="note"
            className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs leading-relaxed text-amber-950"
          >
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <span>
              自動検出には漏れの可能性があります（敬称のない個人名や社内固有の案件名など）。AIへ送信する前にマスク結果を目視で確認し、漏れがあればすぐ下の「追加でマスクしたい言葉」へ登録してください。
            </span>
          </div>
        </div>
      </div>

      {/* 追加でマスクしたい言葉（Chip入力UI・常時表示） */}
      <div
        data-testid="custom-terms-panel"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="custom-terms-input"
            className="text-xs font-bold text-slate-800"
          >
            追加でマスクしたい言葉（案件名・固有名詞など・2文字以上）
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              data-testid="remember-custom-terms-checkbox"
              checked={rememberCustomTerms}
              onChange={(e) => setRememberCustomTerms(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
            />
            ブラウザに記憶
          </label>
        </div>

        <div className="mt-2 flex items-center gap-2">
          <input
            id="custom-terms-input"
            data-testid="custom-terms-input"
            type="text"
            value={customTermDraft}
            onCompositionStart={() => {
              isComposingRef.current = true
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false
            }}
            onChange={(e) => {
              setCustomTermDraft(e.target.value)
              if (customTermError) setCustomTermError(null)
            }}
            onKeyDown={handleCustomInputKeyDown}
            onPaste={handleCustomInputPaste}
            placeholder="例: プロジェクトX、取引先A社"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
          />
          <button
            type="button"
            data-testid="add-custom-term-btn"
            onClick={() => commitCustomTerms(customTermDraft)}
            disabled={!customTermDraft.trim()}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            追加
          </button>
        </div>

        {customTermError && (
          <p
            role="alert"
            data-testid="custom-term-error"
            className="mt-1.5 text-xs font-medium text-rose-700"
          >
            {customTermError}
          </p>
        )}

        {!customTermError && draftSplit.validTerms.length > 0 && (
          <p className="mt-1.5 text-[11px] text-sky-800">
            Enter キーまたは「追加」ボタンでチップとして固定できます（入力中の語句もマスク結果へ即時反映中）。
          </p>
        )}

        {customTerms.length > 0 && (
          <div
            data-testid="custom-terms-chips"
            className="mt-2.5 flex flex-wrap items-center gap-1.5"
          >
            {customTerms.map((term) => {
              const hitCount = customMatchCountMap.get(term) ?? 0
              return (
                <span
                  key={term}
                  data-testid="custom-term-chip"
                  className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-sky-200 bg-white py-1 pr-1 pl-2.5 text-xs font-medium text-slate-800 shadow-2xs"
                >
                  <span className="min-w-0 truncate font-mono" title={term}>
                    {term}
                  </span>
                  {sourceText.length > 0 && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        hitCount > 0
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {hitCount > 0 ? `×${hitCount}` : '0件'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => removeCustomTerm(term)}
                    aria-label={`「${term}」を削除`}
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              )
            })}
            {customTerms.length >= 2 && (
              <button
                type="button"
                onClick={clearAllCustomTerms}
                className="px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 transition hover:text-rose-600"
              >
                すべて外す
              </button>
            )}
          </div>
        )}
      </div>

      {/* 置換辞書チップ一覧（置換がある時のみ展開表示、0件時は控えめな1行） */}
      {maskResult.entries.length === 0 ? (
        <p className="text-xs text-slate-500">
          テキストを入力すると検出された項目と仮名トークンの対応表が表示されます。
        </p>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {maskResult.entries.map((entry) => (
              <div
                key={entry.token}
                className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono font-bold text-sky-800">{entry.token}</span>
                  <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                    {CATEGORY_BADGE_NAME[entry.category]}
                  </span>
                  <p className="mt-0.5 truncate font-mono text-slate-600" title={entry.original}>
                    {entry.original}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-500">
                  x{entry.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 自動検出カテゴリ設定（折りたたみ） */}
      <details className="group rounded-xl border border-slate-200 bg-slate-50/60">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-bold text-slate-700 hover:text-slate-900">
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-700" />
            自動検出カテゴリの選択（{activeCategoryCount}/{CATEGORY_LABELS.length}）
          </span>
          <ChevronDown className="h-4 w-4 text-slate-400 transition-transform duration-200 group-open:rotate-180" />
        </summary>
        <div className="border-t border-slate-200 bg-white p-4 rounded-b-xl">
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_LABELS.map((item) => {
              const active = options[item.key]
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleOption(item.key)}
                  aria-pressed={active}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>
      </details>

      {/* Step 2: AIの回答復元 */}
      <div className="border-t border-slate-200 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-emerald-700" />
            <h2 className="text-sm font-bold text-slate-900">
              3. AIの回答を復元
            </h2>
          </div>
          <span className="text-xs font-semibold tabular-nums text-emerald-800">
            復元箇所: {restoreResult.restoredCount} 件
          </span>
        </div>

        {restoreResult.unresolvedTokens.length > 0 && (
          <div
            data-testid="pii-unresolved-warning"
            role="status"
            className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              未復元トークン: {restoreResult.unresolvedTokens.join(', ')}（元の文章の置換辞書に一致する項目がありません）
            </span>
          </div>
        )}

        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div>
            <label
              htmlFor="ai-response-input"
              className="block text-xs font-semibold text-slate-700"
            >
              AIの回答を貼り付け
            </label>
            <textarea
              id="ai-response-input"
              rows={5}
              value={aiResponseText}
              onChange={(e) => setAiResponseText(e.target.value)}
              placeholder="[EMAIL_1] や [PERSON_1] を含むAIの返答を貼り付け..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ai-restored-output"
                className="text-xs font-semibold text-slate-700"
              >
                復元済みテキスト
              </label>
              <button
                type="button"
                onClick={() => handleCopy(restoreResult.restoredText, 'restored')}
                disabled={!restoreResult.restoredText}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {copiedKey === 'restored' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    コピー完了
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    コピー
                  </>
                )}
              </button>
            </div>
            <textarea
              id="ai-restored-output"
              rows={5}
              readOnly
              value={restoreResult.restoredText}
              placeholder="トークンが元の文字列へ自動復元されます..."
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
