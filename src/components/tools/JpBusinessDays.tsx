import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  Calculator,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Info,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  DEFAULT_BASE_DATE_ISO,
  DEFAULT_RANGE_END_ISO,
  DEFAULT_RANGE_START_ISO,
  ERA_DEFINITIONS,
  HOLIDAY_MAX_YEAR,
  HOLIDAY_MIN_YEAR,
  OFFICIAL_GAZETTE_CONFIRMED_YEAR,
  SAMPLE_SILVER_WEEK_SCENARIO,
  buildCalendarMonthGrid,
  calculateBusinessDayOffset,
  calculatePaymentDueDate,
  convertIsoToWareki,
  convertWarekiToIso,
  countBusinessDaysInRange,
  formatScheduleDelimited,
  getDefaultHolidayRules,
  getInitialDates,
  parseIsoDate,
  type ClosingDayOption,
  type DayScheduleRow,
  type EraKey,
  type HolidayRuleConfig,
  type HolidayShiftMode,
  type PaymentDayOption,
  type YearEndPreset,
} from '../../lib/tools/jp-business-days'

type MainTab = 'offset' | 'range' | 'payment'

const STORAGE_KEY = 'temotobox_jp_business_days_rules_v1'

const YEAR_END_PRESETS: {
  id: YearEndPreset
  label: string
  shortHint: string
}[] = [
  { id: 'none', label: '祝日法のみ', shortHint: '土日祝のみ（1/1元日のみ休）' },
  { id: 'bank', label: '銀行休業日', shortHint: '12/31〜1/3 休業（銀行法施行令）' },
  { id: 'government', label: '官公庁基準', shortHint: '12/29〜1/3 休業（行政機関休日法）' },
  { id: 'corporate', label: '一般企業例', shortHint: '12/29〜1/4 休業' },
]

const WEEKDAY_BUTTONS: { index: number; label: string }[] = [
  { index: 0, label: '日' },
  { index: 1, label: '月' },
  { index: 2, label: '火' },
  { index: 3, label: '水' },
  { index: 4, label: '木' },
  { index: 5, label: '金' },
  { index: 6, label: '土' },
]

const QUICK_OFFSETS: { label: string; value: number }[] = [
  { label: '+1営業日', value: 1 },
  { label: '+3営業日', value: 3 },
  { label: '+5営業日', value: 5 },
  { label: '+10営業日', value: 10 },
  { label: '-3日(逆算)', value: -3 },
  { label: '-5日(逆算)', value: -5 },
]

const PAYMENT_PRESETS: {
  label: string
  closingDay: ClosingDayOption
  monthOffset: 0 | 1 | 2 | 3
  paymentDay: PaymentDayOption
}[] = [
  { label: '月末締め・翌月末払い', closingDay: 'end', monthOffset: 1, paymentDay: 'end' },
  { label: '月末締め・翌々月末払い', closingDay: 'end', monthOffset: 2, paymentDay: 'end' },
  { label: '20日締め・翌月25日払い', closingDay: 20, monthOffset: 1, paymentDay: 25 },
  { label: '15日締め・翌月末払い', closingDay: 15, monthOffset: 1, paymentDay: 'end' },
]

export default function JpBusinessDays() {
  const [activeTab, setActiveTab] = useState<MainTab>('offset')

  // 共通休業日ルール
  const [rules, setRules] = useState<HolidayRuleConfig>(() =>
    getDefaultHolidayRules()
  )
  const [rememberRules, setRememberRules] = useState(false)

  // Tab 1: 営業日加減算・納期逆算
  const [baseDateIso, setBaseDateIso] = useState(DEFAULT_BASE_DATE_ISO)
  const [offsetDirection, setOffsetDirection] = useState<'after' | 'before'>('after')
  const [offsetCountInput, setOffsetCountInput] = useState('5')
  const [includeStartDay, setIncludeStartDay] = useState(false)

  // Tab 2: 期間の日数・稼働時間
  const [rangeStartIso, setRangeStartIso] = useState(DEFAULT_RANGE_START_ISO)
  const [rangeEndIso, setRangeEndIso] = useState(DEFAULT_RANGE_END_ISO)
  const [includeEndDate, setIncludeEndDate] = useState(true)
  const [hoursPerDayInput, setHoursPerDayInput] = useState('8')

  // Tab 3: 支払期日・和暦変換
  const [transactionDateIso, setTransactionDateIso] = useState(DEFAULT_BASE_DATE_ISO)
  const [closingDay, setClosingDay] = useState<ClosingDayOption>('end')
  const [monthOffset, setMonthOffset] = useState<0 | 1 | 2 | 3>(1)
  const [paymentDay, setPaymentDay] = useState<PaymentDayOption>('end')
  const [holidayShift, setHolidayShift] = useState<HolidayShiftMode>('before')

  // 和暦 ➔ 西暦 逆変換ミニフォーム（Tab 3 下段）
  const [warekiConverterDirection, setWarekiConverterDirection] = useState<
    'iso-to-wareki' | 'wareki-to-iso'
  >('iso-to-wareki')
  const [seirekiCheckIso, setSeirekiCheckIso] = useState(DEFAULT_BASE_DATE_ISO)
  const [warekiEra, setWarekiEra] = useState<EraKey>('reiwa')
  const [warekiYearInput, setWarekiYearInput] = useState('8')
  const [warekiMonthInput, setWarekiMonthInput] = useState('12')
  const [warekiDayInput, setWarekiDayInput] = useState('1')

  // カレンダー表示月
  const [calendarYearMonth, setCalendarYearMonth] = useState<{
    year: number
    month: number
  }>({ year: 2026, month: 12 })

  // コピー状態・CSV Blob URL
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [csvDownloadUrl, setCsvDownloadUrl] = useState<string | null>(null)

  const applyInitialDates = () => {
    const initial = getInitialDates()
    setBaseDateIso(initial.today)
    setRangeStartIso(initial.monthStart)
    setRangeEndIso(initial.monthEnd)
    setTransactionDateIso(initial.today)
    setSeirekiCheckIso(initial.today)
    setWarekiYearInput(initial.reiwa.year)
    setWarekiMonthInput(initial.reiwa.month)
    setWarekiDayInput(initial.reiwa.day)
  }

  // 静的HTMLの日付はビルド時と同じ固定値なので、開いた後に今日（JST）へ合わせる（L-46）
  useEffect(applyInitialDates, [])

  // マウント時にユーザーが過去に明示保存していた場合のみ localStorage を復元
  useEffect(() => {
    try {
      const savedRaw = window.localStorage.getItem(STORAGE_KEY)
      if (!savedRaw) return
      const parsed = JSON.parse(savedRaw) as Partial<HolidayRuleConfig>
      if (parsed && typeof parsed === 'object') {
        setRules((prev) => ({
          yearEndPreset:
            parsed.yearEndPreset === 'bank' ||
            parsed.yearEndPreset === 'government' ||
            parsed.yearEndPreset === 'corporate'
              ? parsed.yearEndPreset
              : 'none',
          includeObon: Boolean(parsed.includeObon),
          includeNationalHolidays:
            typeof parsed.includeNationalHolidays === 'boolean'
              ? parsed.includeNationalHolidays
              : true,
          closedWeekdays: Array.isArray(parsed.closedWeekdays)
            ? parsed.closedWeekdays.filter(
                (n): n is number => Number.isInteger(n) && n >= 0 && n <= 6
              )
            : prev.closedWeekdays,
          customHolidaysText:
            typeof parsed.customHolidaysText === 'string'
              ? parsed.customHolidaysText.slice(0, 2000)
              : '',
        }))
        setRememberRules(true)
      }
    } catch {
      // ストレージ制限環境では無視
    }
  }, [])

  // Opt-in ON 時のみ localStorage へ同期
  useEffect(() => {
    if (!rememberRules) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rules))
    } catch {
      // ignore quota errors
    }
  }, [rememberRules, rules])

  const parsedOffsetDays = useMemo(() => {
    const num = Number(offsetCountInput)
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) return null
    if (num === 0) return 0
    return offsetDirection === 'after' ? num : -num
  }, [offsetCountInput, offsetDirection])

  const offsetResult = useMemo(() => {
    if (parsedOffsetDays === null) {
      return {
        ok: false,
        error: '営業日数には 0 以上の整数を入力してください。',
      }
    }
    return calculateBusinessDayOffset({
      baseDateIso,
      offsetDays: parsedOffsetDays,
      includeStartDay,
      rules,
    })
  }, [baseDateIso, parsedOffsetDays, includeStartDay, rules])

  const rangeResult = useMemo(() => {
    const hours = Number(hoursPerDayInput)
    return countBusinessDaysInRange({
      startDateIso: rangeStartIso,
      endDateIso: rangeEndIso,
      includeEndDate,
      hoursPerDay: hours,
      rules,
    })
  }, [rangeStartIso, rangeEndIso, includeEndDate, hoursPerDayInput, rules])

  const paymentResult = useMemo(() => {
    return calculatePaymentDueDate({
      transactionDateIso,
      closingDay,
      monthOffset,
      paymentDay,
      holidayShift,
      rules,
    })
  }, [transactionDateIso, closingDay, monthOffset, paymentDay, holidayShift, rules])

  const warekiCheckResult = useMemo(() => {
    if (warekiConverterDirection === 'iso-to-wareki') {
      return convertIsoToWareki(seirekiCheckIso)
    }
    return convertWarekiToIso(
      warekiEra,
      warekiYearInput,
      Number(warekiMonthInput),
      Number(warekiDayInput)
    )
  }, [
    warekiConverterDirection,
    seirekiCheckIso,
    warekiEra,
    warekiYearInput,
    warekiMonthInput,
    warekiDayInput,
  ])

  // アクティブ計算結果に応じたスケジュール行とCSV Blob生成
  const activeScheduleRows: DayScheduleRow[] = useMemo(() => {
    if (activeTab === 'offset' && offsetResult.ok && offsetResult.scheduleRows) {
      return offsetResult.scheduleRows
    }
    if (activeTab === 'range' && rangeResult.ok && rangeResult.scheduleRows) {
      return rangeResult.scheduleRows
    }
    return []
  }, [activeTab, offsetResult, rangeResult])

  useEffect(() => {
    if (activeScheduleRows.length === 0) {
      setCsvDownloadUrl(null)
      return
    }
    const csvContent = `\uFEFF${formatScheduleDelimited(activeScheduleRows, ',')}`
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    setCsvDownloadUrl(url)
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [activeScheduleRows])

  // 目標日や開始日が変化したときカレンダー月を自動追従
  useEffect(() => {
    let focusIso: string | undefined
    if (activeTab === 'offset') {
      focusIso = offsetResult.ok ? offsetResult.targetDateIso : baseDateIso
    } else if (activeTab === 'range') {
      focusIso = rangeStartIso
    } else {
      focusIso = paymentResult.ok
        ? paymentResult.adjustedDueDateIso
        : transactionDateIso
    }
    const parsed = focusIso ? parseIsoDate(focusIso) : null
    if (
      parsed &&
      parsed.year >= HOLIDAY_MIN_YEAR &&
      parsed.year <= HOLIDAY_MAX_YEAR
    ) {
      setCalendarYearMonth({ year: parsed.year, month: parsed.month })
    }
  }, [
    activeTab,
    offsetResult.ok,
    offsetResult.targetDateIso,
    baseDateIso,
    rangeStartIso,
    paymentResult.ok,
    paymentResult.adjustedDueDateIso,
    transactionDateIso,
  ])

  const calendarGrid = useMemo(() => {
    const stepMap = new Map<string, number>()
    for (const row of activeScheduleRows) {
      if (row.stepNumber !== null && row.stepNumber > 0) {
        stepMap.set(row.iso, row.stepNumber)
      }
    }

    if (activeTab === 'offset') {
      return buildCalendarMonthGrid({
        year: calendarYearMonth.year,
        month: calendarYearMonth.month,
        rules,
        baseDateIso: offsetResult.ok ? offsetResult.baseDateIso : baseDateIso,
        targetDateIso: offsetResult.ok ? offsetResult.targetDateIso : null,
        rangeStartIso: offsetResult.ok ? offsetResult.baseDateIso : null,
        rangeEndIso: offsetResult.ok ? offsetResult.targetDateIso : null,
        stepNumberByIso: stepMap,
      })
    }

    if (activeTab === 'range') {
      return buildCalendarMonthGrid({
        year: calendarYearMonth.year,
        month: calendarYearMonth.month,
        rules,
        baseDateIso: rangeResult.ok ? rangeResult.startDateIso : rangeStartIso,
        targetDateIso: rangeResult.ok ? rangeResult.effectiveEndDateIso : rangeEndIso,
        rangeStartIso: rangeResult.ok ? rangeResult.startDateIso : null,
        rangeEndIso: rangeResult.ok ? rangeResult.effectiveEndDateIso : null,
        stepNumberByIso: stepMap,
      })
    }

    return buildCalendarMonthGrid({
      year: calendarYearMonth.year,
      month: calendarYearMonth.month,
      rules,
      baseDateIso: paymentResult.ok ? paymentResult.closingDateIso : null,
      targetDateIso: paymentResult.ok ? paymentResult.adjustedDueDateIso : null,
      rangeStartIso: paymentResult.ok ? paymentResult.closingDateIso : null,
      rangeEndIso: paymentResult.ok ? paymentResult.adjustedDueDateIso : null,
    })
  }, [
    activeTab,
    calendarYearMonth,
    rules,
    activeScheduleRows,
    offsetResult,
    baseDateIso,
    rangeResult,
    rangeStartIso,
    rangeEndIso,
    paymentResult,
  ])

  const copyText = async (key: string, value: string | undefined) => {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 2000)
    } catch {
      // ignore clipboard errors in restricted environments
    }
  }

  const handleSetJstToday = () => {
    const { today, monthEnd } = getInitialDates()
    setBaseDateIso(today)
    setTransactionDateIso(today)
    setSeirekiCheckIso(today)
    setRangeStartIso(today)
    setRangeEndIso(monthEnd)
  }

  const handleLoadSilverWeekSample = () => {
    setBaseDateIso(SAMPLE_SILVER_WEEK_SCENARIO.baseDateIso)
    setOffsetDirection('after')
    setOffsetCountInput(String(SAMPLE_SILVER_WEEK_SCENARIO.offsetDays))
    setIncludeStartDay(false)
    setRangeStartIso(SAMPLE_SILVER_WEEK_SCENARIO.rangeStartIso)
    setRangeEndIso(SAMPLE_SILVER_WEEK_SCENARIO.rangeEndIso)
    setTransactionDateIso(SAMPLE_SILVER_WEEK_SCENARIO.transactionDateIso)
    setClosingDay('end')
    setMonthOffset(1)
    setPaymentDay('end')
    setHolidayShift('before')
    setRules((prev) => ({
      ...prev,
      yearEndPreset: activeTab === 'payment' ? 'bank' : prev.yearEndPreset,
    }))
  }

  const handleResetAll = () => {
    setRules(getDefaultHolidayRules())
    applyInitialDates()
    setOffsetDirection('after')
    setOffsetCountInput('5')
    setIncludeStartDay(false)
    setIncludeEndDate(true)
    setHoursPerDayInput('8')
    setClosingDay('end')
    setMonthOffset(1)
    setPaymentDay('end')
    setHolidayShift('before')
    setCopiedKey(null)
  }

  const toggleClosedWeekday = (dayIdx: number) => {
    setRules((prev) => {
      const exists = prev.closedWeekdays.includes(dayIdx)
      const next = exists
        ? prev.closedWeekdays.filter((w) => w !== dayIdx)
        : [...prev.closedWeekdays, dayIdx].sort((a, b) => a - b)
      return { ...prev, closedWeekdays: next }
    })
  }

  const handleToggleRemember = (checked: boolean) => {
    setRememberRules(checked)
    if (!checked) {
      try {
        window.localStorage.removeItem(STORAGE_KEY)
      } catch {
        // ignore
      }
    }
  }

  const handleClearSavedStorage = () => {
    setRememberRules(false)
    setRules(getDefaultHolidayRules())
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  const shiftCalendarMonth = (delta: number) => {
    setCalendarYearMonth((prev) => {
      const total = prev.year * 12 + (prev.month - 1) + delta
      const nextYear = Math.floor(total / 12)
      const nextMonth = (((total % 12) + 12) % 12) + 1
      if (nextYear < HOLIDAY_MIN_YEAR || nextYear > HOLIDAY_MAX_YEAR) {
        return prev
      }
      return { year: nextYear, month: nextMonth }
    })
  }

  const ruleSummaryBadge = useMemo(() => {
    const weekdayNames = rules.closedWeekdays
      .slice()
      .sort((a, b) => a - b)
      .map((w) => WEEKDAY_BUTTONS[w]?.label)
      .join('・')
    const base = weekdayNames ? `${weekdayNames}休` : '定休なし'
    const hol = rules.includeNationalHolidays ? '＋祝休' : ''
    const ye =
      rules.yearEndPreset === 'bank'
        ? '＋銀行年末'
        : rules.yearEndPreset === 'government'
          ? '＋官公庁年末'
          : rules.yearEndPreset === 'corporate'
            ? '＋企業年末'
            : ''
    const obon = rules.includeObon ? '＋お盆' : ''
    const custom = rules.customHolidaysText.trim() ? '＋独自休' : ''
    return `${base}${hol}${ye}${obon}${custom}`
  }, [rules])

  const activeUsesEstimatedEquinox =
    (activeTab === 'offset' && Boolean(offsetResult.usesEstimatedEquinox)) ||
    (activeTab === 'range' && Boolean(rangeResult.usesEstimatedEquinox)) ||
    (activeTab === 'payment' && Boolean(paymentResult.usesEstimatedEquinox))

  const activeInvalidCustomEntries =
    (activeTab === 'offset' ? offsetResult.invalidCustomEntries : undefined) ??
    (activeTab === 'range' ? rangeResult.invalidCustomEntries : undefined) ??
    (activeTab === 'payment' ? paymentResult.invalidCustomEntries : undefined) ??
    []

  return (
    <div className="space-y-4">
      {/* 最上段: 3モード切替タブ + クイック操作ボタン */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="計算モード切替"
          className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'offset'}
            onClick={() => setActiveTab('offset')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-bold transition sm:px-3.5 sm:text-sm ${
              activeTab === 'offset'
                ? 'bg-white text-sky-800 shadow-xs ring-1 ring-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calendar className="hidden h-3.5 w-3.5 shrink-0 sm:inline" aria-hidden="true" />
            <span>営業日加減算</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'range'}
            onClick={() => setActiveTab('range')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-bold transition sm:px-3.5 sm:text-sm ${
              activeTab === 'range'
                ? 'bg-white text-sky-800 shadow-xs ring-1 ring-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calculator className="hidden h-3.5 w-3.5 shrink-0 sm:inline" aria-hidden="true" />
            <span>期間の日数</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'payment'}
            onClick={() => setActiveTab('payment')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-bold transition sm:px-3.5 sm:text-sm ${
              activeTab === 'payment'
                ? 'bg-white text-sky-800 shadow-xs ring-1 ring-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowRightLeft className="hidden h-3.5 w-3.5 shrink-0 sm:inline" aria-hidden="true" />
            <span>支払期日・和暦</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleSetJstToday}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-400 hover:text-sky-800"
          >
            <Clock className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
            今日(JST)をセット
          </button>
          <button
            type="button"
            onClick={handleLoadSilverWeekSample}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            連休サンプルを試す
          </button>
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            初期値に戻す
          </button>
        </div>
      </div>

      {/* 共通休業日プリセット1行バー + 折りたたみ詳細設定 */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-700">年末年始・休日基準:</span>
            <div
              role="group"
              aria-label="年末年始休業プリセット"
              className="flex flex-wrap gap-1"
            >
              {YEAR_END_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.shortHint}
                  onClick={() =>
                    setRules((prev) => ({ ...prev, yearEndPreset: preset.id }))
                  }
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    rules.yearEndPreset === preset.id
                      ? 'bg-sky-700 text-white shadow-2xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-sky-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={rules.includeObon}
              onChange={(e) =>
                setRules((prev) => ({ ...prev, includeObon: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700 focus:ring-sky-500"
            />
            お盆休（8/13〜8/15）を除外
          </label>
        </div>

        <details className="group mt-2 border-t border-slate-200/80 pt-2">
          <summary
            data-testid="custom-rules-summary"
            className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-700 hover:text-sky-800"
          >
            <span className="flex flex-wrap items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
              <span>独自休業日・定休日カスタマイズ</span>
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                現在: {ruleSummaryBadge}
              </span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[11px] text-sky-700 group-open:hidden">
              開く
            </span>
            <span className="hidden shrink-0 whitespace-nowrap text-[11px] text-slate-500 group-open:inline">
              閉じる
            </span>
          </summary>

          <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <span className="block text-xs font-bold text-slate-800">
                  定休曜日（選択した曜日を休業日として除外）
                </span>
                <div
                  role="group"
                  aria-label="定休曜日の選択"
                  className="mt-1.5 flex flex-wrap gap-1.5"
                >
                  {WEEKDAY_BUTTONS.map((w) => {
                    const active = rules.closedWeekdays.includes(w.index)
                    return (
                      <button
                        key={w.index}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleClosedWeekday(w.index)}
                        className={`h-8 w-9 rounded-md text-xs font-bold transition ${
                          active
                            ? 'bg-rose-600 text-white shadow-2xs'
                            : 'border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {w.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={rules.includeNationalHolidays}
                  onChange={(e) =>
                    setRules((prev) => ({
                      ...prev,
                      includeNationalHolidays: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-sky-700 focus:ring-sky-500"
                />
                国民の祝日・振替休日・国民の休日を休業日にする
              </label>
            </div>

            <div>
              <label
                htmlFor="custom-holidays-input"
                className="block text-xs font-bold text-slate-800"
              >
                自社独自の休業日・計画有給・夏季休暇（1行1件、範囲指定可）
              </label>
              <textarea
                id="custom-holidays-input"
                rows={2}
                value={rules.customHolidaysText}
                onChange={(e) =>
                  setRules((prev) => ({
                    ...prev,
                    customHolidaysText: e.target.value,
                  }))
                }
                placeholder="例: 2026-10-01 創立記念日&#10;2026-08-10..2026-08-14 夏季特別休業"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none"
              />
              {activeInvalidCustomEntries.length > 0 && (
                <p className="mt-1 text-xs font-medium text-amber-700">
                  書式エラーのため無視された行: {activeInvalidCustomEntries.join(' / ')}（YYYY-MM-DD または YYYY-MM-DD..YYYY-MM-DD で入力してください）
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={rememberRules}
                  onChange={(e) => handleToggleRemember(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700 focus:ring-sky-500"
                />
                休業日ルールをお使いのブラウザ内（localStorage）にのみ記憶する
              </label>
              {rememberRules && (
                <button
                  type="button"
                  onClick={handleClearSavedStorage}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  記憶データを消去
                </button>
              )}
            </div>
          </div>
        </details>
      </div>

      {/* メイン2カラム（PC: 左7列 入力・結果 / 右5列 月間検算カレンダー） */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          {/* ==================== TAB 1: 営業日加減算 ==================== */}
          {activeTab === 'offset' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 sm:p-4">
                <div className="space-y-3">
                  <div className="min-w-0 sm:max-w-xs">
                    <label
                      htmlFor="offset-base-date"
                      className="block text-xs font-bold text-slate-800"
                    >
                      基準日（受注日・起算日・納品締切日）
                    </label>
                    <input
                      id="offset-base-date"
                      type="date"
                      min={`${HOLIDAY_MIN_YEAR}-01-01`}
                      max={`${HOLIDAY_MAX_YEAR}-12-31`}
                      value={baseDateIso}
                      onChange={(e) => setBaseDateIso(e.target.value)}
                      className="mt-1 block w-full max-w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="offset-days-input"
                      className="block text-xs font-bold text-slate-800"
                    >
                      加減算する営業日数
                    </label>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 sm:max-w-md">
                      <input
                        id="offset-days-input"
                        type="number"
                        min={0}
                        max={2500}
                        inputMode="numeric"
                        value={offsetCountInput}
                        onChange={(e) => setOffsetCountInput(e.target.value)}
                        className="w-20 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-bold text-slate-900 tabular-nums focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none sm:w-24"
                      />
                      <div
                        role="group"
                        aria-label="営業日の計算方向"
                        className="flex min-w-0 flex-1 gap-1 rounded-lg bg-slate-200/70 p-0.5"
                      >
                        <button
                          type="button"
                          onClick={() => setOffsetDirection('after')}
                          className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-center text-xs font-bold transition ${
                            offsetDirection === 'after'
                              ? 'bg-sky-700 text-white shadow-2xs'
                              : 'text-slate-700 hover:text-slate-900'
                          }`}
                        >
                          営業日後
                        </button>
                        <button
                          type="button"
                          onClick={() => setOffsetDirection('before')}
                          className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-center text-xs font-bold transition ${
                            offsetDirection === 'before'
                              ? 'bg-indigo-700 text-white shadow-2xs'
                              : 'text-slate-700 hover:text-slate-900'
                          }`}
                        >
                          営業日前・逆算
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* クイックチップ */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">早見:</span>
                  {QUICK_OFFSETS.map((q) => {
                    const isSelected =
                      parsedOffsetDays === q.value
                    return (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => {
                          setOffsetDirection(q.value >= 0 ? 'after' : 'before')
                          setOffsetCountInput(String(Math.abs(q.value)))
                        }}
                        className={`rounded-md px-2 py-1 text-xs font-semibold transition ${
                          isSelected
                            ? 'bg-sky-100 text-sky-900 ring-1 ring-sky-400'
                            : 'border border-slate-200 bg-white text-slate-700 hover:border-sky-300'
                        }`}
                      >
                        {q.label}
                      </button>
                    )
                  })}
                </div>

                {/* 起算日（初日算入・不算入）の平易選択 */}
                <fieldset className="mt-3 border-t border-slate-200/80 pt-2.5">
                  <legend className="text-xs font-bold text-slate-800">
                    基準日（当日）の数え方
                  </legend>
                  <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <label
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs transition ${
                        !includeStartDay
                          ? 'border-sky-500 bg-sky-50/70 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="include-start-mode"
                        checked={!includeStartDay}
                        onChange={() => setIncludeStartDay(false)}
                        className="mt-0.5 text-sky-700 focus:ring-sky-500"
                      />
                      <span>
                        <strong className="block font-bold">
                          翌営業日（前営業日）を1日目とする
                        </strong>
                        <span className="text-[11px] text-slate-500">
                          標準・民法140条原則・Excel WORKDAY互換
                        </span>
                      </span>
                    </label>
                    <label
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs transition ${
                        includeStartDay
                          ? 'border-sky-500 bg-sky-50/70 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="include-start-mode"
                        checked={includeStartDay}
                        onChange={() => setIncludeStartDay(true)}
                        className="mt-0.5 text-sky-700 focus:ring-sky-500"
                      />
                      <span>
                        <strong className="block font-bold">
                          基準日当日を1日目に含める
                        </strong>
                        <span className="text-[11px] text-slate-500">
                          当日受付分を含むN営業日出荷・実稼働確保
                        </span>
                      </span>
                    </label>
                  </div>
                </fieldset>
              </div>

              {/* 結果ビッグカード */}
              {offsetResult.ok ? (
                <div
                  data-testid="offset-result-card"
                  className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/80 via-white to-white p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-900">
                      {offsetResult.offsetDays! > 0
                        ? `${offsetResult.offsetDays}営業日後`
                        : offsetResult.offsetDays! < 0
                          ? `${Math.abs(offsetResult.offsetDays!)}営業日前（逆算期限）`
                          : '当営業日（0営業日）'}
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      {offsetResult.targetWareki?.fiscalYearLabel}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p
                      data-testid="offset-target-date"
                      className="text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums sm:text-3xl"
                    >
                      {offsetResult.targetDateFormatted}
                    </p>
                    <p className="text-sm font-bold text-slate-600">
                      {offsetResult.targetWareki?.warekiDateLabel}（{offsetResult.targetDateIso}）
                    </p>
                  </div>

                  {offsetResult.startDayAdjustedNote && (
                    <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                      <span>{offsetResult.startDayAdjustedNote}</span>
                    </div>
                  )}

                  {/* 除外された休日の検算サマリー */}
                  <div className="mt-3 rounded-xl border border-slate-200/90 bg-slate-50/80 p-3 text-xs text-slate-700">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold">
                      <span>総暦日数: {offsetResult.calendarSpanDays}日間</span>
                      <span>
                        スキップした休日: 計{' '}
                        <strong className="text-rose-700">
                          {offsetResult.skippedTotalDays}日
                        </strong>
                        （定休日 {offsetResult.skippedRegularClosedDays}日）
                      </span>
                    </div>
                    {(offsetResult.skippedNationalHolidays!.length > 0 ||
                      offsetResult.skippedCompanyHolidays!.length > 0) && (
                      <div
                        data-testid="skipped-holidays-list"
                        className="mt-2 flex flex-wrap gap-1.5"
                      >
                        {offsetResult.skippedNationalHolidays!.map((h) => (
                          <span
                            key={h.iso}
                            className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800"
                          >
                            {h.iso.slice(5)}({h.weekdayJa}) {h.name}
                          </span>
                        ))}
                        {offsetResult.skippedCompanyHolidays!.map((c) => (
                          <span
                            key={c.iso}
                            className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
                          >
                            {c.iso.slice(5)}({c.weekdayJa}) {c.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* コピー・出力ボタン群 */}
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        copyText('offset-quote', offsetResult.quoteCopyText)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-sky-800"
                    >
                      {copiedKey === 'offset-quote' ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedKey === 'offset-quote'
                        ? 'コピーしました'
                        : '見積・連絡文コピー'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyText('offset-iso', offsetResult.targetDateIso)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
                    >
                      {copiedKey === 'offset-iso' ? 'コピー済' : `${offsetResult.targetDateIso}`}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          'offset-wareki',
                          offsetResult.targetWareki?.warekiWithWeekday
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
                    >
                      {copiedKey === 'offset-wareki'
                        ? 'コピー済'
                        : offsetResult.targetWareki?.warekiDateLabel}
                    </button>
                    {csvDownloadUrl && (
                      <a
                        href={csvDownloadUrl}
                        download={`business-days-${offsetResult.baseDateIso}-to-${offsetResult.targetDateIso}.csv`}
                        data-testid="download-schedule-csv"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
                      >
                        <Download className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        内訳CSV保存
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  role="alert"
                  data-testid="calc-error-alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                  <span>{offsetResult.error}</span>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: 期間の日数・稼働時間 ==================== */}
          {activeTab === 'range' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 sm:p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor="range-start-date"
                      className="block text-xs font-bold text-slate-800"
                    >
                      開始日
                    </label>
                    <input
                      id="range-start-date"
                      type="date"
                      min={`${HOLIDAY_MIN_YEAR}-01-01`}
                      max={`${HOLIDAY_MAX_YEAR}-12-31`}
                      value={rangeStartIso}
                      onChange={(e) => setRangeStartIso(e.target.value)}
                      className="mt-1 block w-full max-w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none"
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="range-end-date"
                      className="block text-xs font-bold text-slate-800"
                    >
                      終了日
                    </label>
                    <input
                      id="range-end-date"
                      type="date"
                      min={`${HOLIDAY_MIN_YEAR}-01-01`}
                      max={`${HOLIDAY_MAX_YEAR}-12-31`}
                      value={rangeEndIso}
                      onChange={(e) => setRangeEndIso(e.target.value)}
                      className="mt-1 block w-full max-w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="mt-3 flex flex-col gap-3 border-t border-slate-200/80 pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="hours-per-day-input"
                      className="text-xs font-bold text-slate-800"
                    >
                      1日の所定労働時間:
                    </label>
                    <input
                      id="hours-per-day-input"
                      type="number"
                      step="0.25"
                      min={0.25}
                      max={24}
                      value={hoursPerDayInput}
                      onChange={(e) => setHoursPerDayInput(e.target.value)}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 tabular-nums"
                    />
                    <div className="flex gap-1">
                      {['8', '7.5', '7.75'].map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => setHoursPerDayInput(h)}
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            hoursPerDayInput === h
                              ? 'bg-sky-700 text-white'
                              : 'border border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {h}h
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={includeEndDate}
                      onChange={(e) => setIncludeEndDate(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700 focus:ring-sky-500"
                    />
                    終了日当日を含める（実稼働日数）
                  </label>
                </div>
              </div>

              {rangeResult.ok ? (
                <div
                  data-testid="range-result-card"
                  className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/80 via-white to-white p-4 shadow-2xs sm:p-5"
                >
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-sky-200 bg-white p-3">
                      <span className="text-[11px] font-bold text-sky-800">
                        営業日数（稼働日数）
                      </span>
                      <p
                        data-testid="range-business-days"
                        className="mt-0.5 text-2xl font-extrabold text-slate-900 tabular-nums"
                      >
                        {rangeResult.businessDays}{' '}
                        <span className="text-sm font-bold text-slate-600">日</span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3">
                      <span className="text-[11px] font-bold text-slate-600">
                        所定稼働時間（{rangeResult.hoursPerDay}h/日）
                      </span>
                      <p
                        data-testid="range-working-hours"
                        className="mt-0.5 text-2xl font-extrabold text-slate-900 tabular-nums"
                      >
                        {rangeResult.totalWorkingHours}{' '}
                        <span className="text-sm font-bold text-slate-600">h</span>
                      </p>
                    </div>
                    <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3 sm:col-span-1">
                      <span className="text-[11px] font-bold text-slate-600">
                        総暦日数 / 休日合計
                      </span>
                      <p className="mt-0.5 text-lg font-bold text-slate-800 tabular-nums">
                        {rangeResult.totalCalendarDays}日{' '}
                        <span className="text-xs font-semibold text-rose-700">
                          （休 {rangeResult.nonBusinessDays}日）
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs text-slate-700">
                    <p className="font-semibold">
                      休日内訳（重複なし排他集計）: 定休日 {rangeResult.regularClosedDays}日 ／ 平日の祝休日{' '}
                      {rangeResult.nationalHolidayClosedDays}日 ／ 年末年始・独自休業{' '}
                      {rangeResult.companyClosedDays}日
                      {rangeResult.overlappingHolidayCount! > 0 && (
                        <span className="ml-1 text-[11px] font-normal text-slate-500">
                          （※定休曜日と重なった祝日: {rangeResult.overlappingHolidayCount}日）
                        </span>
                      )}
                    </p>
                    {(rangeResult.holidaysInPeriod!.length > 0 ||
                      rangeResult.companyHolidaysInPeriod!.length > 0) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {rangeResult.holidaysInPeriod!.map((h) => (
                          <span
                            key={h.iso}
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                              h.onRegularClosed
                                ? 'border-slate-200 bg-slate-100 text-slate-600'
                                : 'border-rose-200 bg-rose-50 text-rose-800'
                            }`}
                          >
                            {h.iso.slice(5)}({h.weekdayJa}) {h.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        copyText('range-summary', rangeResult.summaryCopyText)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-sky-800"
                    >
                      {copiedKey === 'range-summary' ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedKey === 'range-summary'
                        ? 'コピーしました'
                        : '集計サマリーをコピー'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          'range-tsv',
                          formatScheduleDelimited(activeScheduleRows, '\t')
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
                    >
                      {copiedKey === 'range-tsv'
                        ? 'TSVコピー済'
                        : 'Excel貼付用TSVコピー'}
                    </button>
                    {csvDownloadUrl && (
                      <a
                        href={csvDownloadUrl}
                        download={`working-days-${rangeResult.startDateIso}-to-${rangeResult.endDateIso}.csv`}
                        data-testid="download-schedule-csv"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
                      >
                        <Download className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        日別CSV保存
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  role="alert"
                  data-testid="calc-error-alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                  <span>{rangeResult.error}</span>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 3: 支払期日・和暦変換 ==================== */}
          {activeTab === 'payment' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-600">定番サイト:</span>
                  {PAYMENT_PRESETS.map((p) => {
                    const active =
                      closingDay === p.closingDay &&
                      monthOffset === p.monthOffset &&
                      paymentDay === p.paymentDay
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setClosingDay(p.closingDay)
                          setMonthOffset(p.monthOffset)
                          setPaymentDay(p.paymentDay)
                        }}
                        className={`rounded-md px-2 py-1 text-xs font-semibold transition ${
                          active
                            ? 'bg-sky-700 text-white'
                            : 'border border-slate-200 bg-white text-slate-700 hover:border-sky-300'
                        }`}
                      >
                        {p.label}
                      </button>
                    )
                  })}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[10.5rem_1fr]">
                  <div className="min-w-0">
                    <label
                      htmlFor="payment-tx-date"
                      className="block text-xs font-bold text-slate-800"
                    >
                      取引日・納品日
                    </label>
                    <input
                      id="payment-tx-date"
                      type="date"
                      min={`${HOLIDAY_MIN_YEAR}-01-01`}
                      max={`${HOLIDAY_MAX_YEAR}-12-31`}
                      value={transactionDateIso}
                      onChange={(e) => setTransactionDateIso(e.target.value)}
                      className="mt-1 block w-full max-w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="holiday-shift-select"
                      className="block text-xs font-bold text-slate-800"
                    >
                      支払日が休日の場合の調整
                    </label>
                    <select
                      id="holiday-shift-select"
                      value={holidayShift}
                      onChange={(e) =>
                        setHolidayShift(e.target.value as HolidayShiftMode)
                      }
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="before">前営業日倒し（銀行振込の実務）</option>
                      <option value="after">翌営業日送り（民法原則・口座振替）</option>
                      <option value="none">休日調整なし（約定日そのまま）</option>
                    </select>
                    <p className="mt-1 text-[11px] leading-snug text-slate-500">
                      銀行振込は前営業日倒し、民法142条原則や口座振替は翌営業日送りが一般的です。
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="closing-day-select"
                      className="block text-[11px] font-bold text-slate-700"
                    >
                      締め日
                    </label>
                    <select
                      id="closing-day-select"
                      value={String(closingDay)}
                      onChange={(e) =>
                        setClosingDay(
                          e.target.value === 'end'
                            ? 'end'
                            : (Number(e.target.value) as ClosingDayOption)
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="end">月末締め</option>
                      <option value="25">25日締め</option>
                      <option value="20">20日締め</option>
                      <option value="15">15日締め</option>
                      <option value="10">10日締め</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="month-offset-select"
                      className="block text-[11px] font-bold text-slate-700"
                    >
                      支払月
                    </label>
                    <select
                      id="month-offset-select"
                      value={String(monthOffset)}
                      onChange={(e) =>
                        setMonthOffset(Number(e.target.value) as 0 | 1 | 2 | 3)
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="0">当月</option>
                      <option value="1">翌月</option>
                      <option value="2">翌々月</option>
                      <option value="3">3ヶ月後</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="payment-day-select"
                      className="block text-[11px] font-bold text-slate-700"
                    >
                      支払日
                    </label>
                    <select
                      id="payment-day-select"
                      value={String(paymentDay)}
                      onChange={(e) =>
                        setPaymentDay(
                          e.target.value === 'end'
                            ? 'end'
                            : (Number(e.target.value) as PaymentDayOption)
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="end">末日払い</option>
                      <option value="25">25日払い</option>
                      <option value="20">20日払い</option>
                      <option value="15">15日払い</option>
                      <option value="10">10日払い</option>
                      <option value="5">5日払い</option>
                    </select>
                  </div>
                </div>
              </div>

              {paymentResult.ok ? (
                <div
                  data-testid="payment-result-card"
                  className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/80 via-white to-white p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      対象締め日: <strong>{paymentResult.closingDateFormatted}</strong>（
                      {paymentResult.closingWareki?.warekiDateLabel}）
                    </span>
                    <span>{paymentResult.adjustedWareki?.fiscalYearLabel}</span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p
                      data-testid="payment-adjusted-date"
                      className="text-2xl font-extrabold text-slate-900 tabular-nums sm:text-3xl"
                    >
                      {paymentResult.adjustedDueDateFormatted}
                    </p>
                    <p className="text-sm font-bold text-slate-600">
                      {paymentResult.adjustedWareki?.warekiDateLabel}
                    </p>
                  </div>

                  {paymentResult.shiftedDays !== 0 && (
                    <p className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">
                      約定支払日（{paymentResult.rawDueDateFormatted}）が休業日のため、
                      <strong>
                        {Math.abs(paymentResult.shiftedDays!)}日
                        {paymentResult.shiftedDays! < 0 ? '前倒し' : '後ろ倒し'}
                      </strong>
                      しました（理由: {paymentResult.shiftReasons?.join(' → ')}）。
                    </p>
                  )}

                  {paymentResult.bankYearEndNotice && (
                    <div
                      data-testid="bank-yearend-notice"
                      className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                      <div>
                        <p>{paymentResult.bankYearEndNotice}</p>
                        <button
                          type="button"
                          onClick={() =>
                            setRules((prev) => ({ ...prev, yearEndPreset: 'bank' }))
                          }
                          className="mt-1 font-bold text-sky-800 underline"
                        >
                          「銀行休業日（12/31〜1/3）」を今すぐ適用する
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        copyText('payment-quote', paymentResult.quoteCopyText)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-800"
                    >
                      {copiedKey === 'payment-quote' ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedKey === 'payment-quote'
                        ? 'コピーしました'
                        : '請求書記載用テキストをコピー'}
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800"
                >
                  {paymentResult.error}
                </div>
              )}

              {/* 和暦 ⇔ 西暦・会計年度 双方向早見パネル */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900">
                    和暦 ⇔ 西暦・年度（明治6年〜令和・改元日境界対応）
                  </h3>
                  <div
                    role="group"
                    aria-label="和暦西暦の変換方向"
                    className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => setWarekiConverterDirection('iso-to-wareki')}
                      className={`rounded-md px-2.5 py-1 ${
                        warekiConverterDirection === 'iso-to-wareki'
                          ? 'bg-white text-sky-800 shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      西暦 ➔ 和暦
                    </button>
                    <button
                      type="button"
                      onClick={() => setWarekiConverterDirection('wareki-to-iso')}
                      className={`rounded-md px-2.5 py-1 ${
                        warekiConverterDirection === 'wareki-to-iso'
                          ? 'bg-white text-sky-800 shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      和暦 ➔ 西暦
                    </button>
                  </div>
                </div>

                {warekiConverterDirection === 'iso-to-wareki' ? (
                  <div className="mt-2.5">
                    <label htmlFor="seireki-check-input" className="sr-only">
                      変換する西暦日付
                    </label>
                    <input
                      id="seireki-check-input"
                      type="date"
                      min="1873-01-01"
                      max="2099-12-31"
                      value={seirekiCheckIso}
                      onChange={(e) => setSeirekiCheckIso(e.target.value)}
                      className="block w-full max-w-full min-w-0 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-900 sm:w-60"
                    />
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:max-w-md">
                    <select
                      aria-label="元号"
                      value={warekiEra}
                      onChange={(e) => setWarekiEra(e.target.value as EraKey)}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-900"
                    >
                      {ERA_DEFINITIONS.map((era) => (
                        <option key={era.key} value={era.key}>
                          {era.name}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="和暦の年（数値または元）"
                      type="text"
                      value={warekiYearInput}
                      onChange={(e) => setWarekiYearInput(e.target.value)}
                      placeholder="8 / 元"
                      className="min-w-0 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold text-slate-900"
                    />
                    <input
                      aria-label="月"
                      type="number"
                      min={1}
                      max={12}
                      value={warekiMonthInput}
                      onChange={(e) => setWarekiMonthInput(e.target.value)}
                      className="min-w-0 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold text-slate-900"
                    />
                    <input
                      aria-label="日"
                      type="number"
                      min={1}
                      max={31}
                      value={warekiDayInput}
                      onChange={(e) => setWarekiDayInput(e.target.value)}
                      className="min-w-0 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold text-slate-900"
                    />
                  </div>
                )}

                {warekiCheckResult.ok ? (
                  <div
                    data-testid="wareki-conversion-output"
                    className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-bold">
                      <span>{warekiCheckResult.warekiWithWeekday}</span>
                      <span className="text-slate-400">/</span>
                      <span>{warekiCheckResult.seirekiWithWeekday}</span>
                      <span className="text-slate-400">/</span>
                      <span className="text-sky-800">
                        {warekiCheckResult.fiscalYearLabel}
                      </span>
                    </div>
                    {warekiCheckResult.eraBoundaryNote && (
                      <p className="mt-1 text-[11px] font-medium text-amber-800">
                        {warekiCheckResult.eraBoundaryNote}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs font-medium text-rose-700">
                    {warekiCheckResult.error}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 官報公示前推算値バッジ + 法務免責バー */}
          {activeUsesEstimatedEquinox && (
            <div
              data-testid="estimated-equinox-badge"
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                <strong>推算値に関する注記:</strong>{' '}
                {OFFICIAL_GAZETTE_CONFIRMED_YEAR + 1}年以降の春分の日・秋分の日は、前年2月の国立天文台『暦要項』官報公示前のため天文学的推算値を用いています（将来の法改正は未反映）。
              </span>
            </div>
          )}

          <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600">
            ※ 本ツールは商取引・業務日程の試算補助を目的としており、税務申告・登記・裁判等の法定期間計算を法的に保証するものではありません。個別契約の支払約定や所管官庁の最新公示を必ずあわせてご確認ください。
          </p>
        </div>

        {/* ==================== 右5列: 月間ビジュアル検算カレンダー ==================== */}
        <div className="min-w-0 space-y-3 lg:col-span-5">
          <div
            data-testid="monthly-visual-calendar"
            className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="前の月を表示"
                onClick={() => shiftCalendarMonth(-1)}
                className=" inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <h2 className="text-sm font-bold text-slate-900 tabular-nums">
                {calendarGrid?.eraHeaderLabel ??
                  `${calendarYearMonth.year}年${calendarYearMonth.month}月`}
              </h2>
              <button
                type="button"
                aria-label="次の月を表示"
                onClick={() => shiftCalendarMonth(1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* 曜日ヘッダー */}
            <div className="mt-2.5 grid grid-cols-7 gap-1 text-center text-[11px] font-bold">
              {WEEKDAY_BUTTONS.map((w) => (
                <div
                  key={w.index}
                  className={
                    w.index === 0
                      ? 'text-rose-600'
                      : w.index === 6
                        ? 'text-sky-700'
                        : 'text-slate-500'
                  }
                >
                  {w.label}
                </div>
              ))}
            </div>

            {/* カレンダー7列グリッド（390px幅で崩れないようセル内は数字＋インジケーターのみ） */}
            {calendarGrid && (
              <div className="mt-1 grid grid-cols-7 gap-1">
                {calendarGrid.weeks.flat().map((cell) => {
                  let bgClass = 'bg-white text-slate-800 border-slate-100'
                  if (!cell.inCurrentMonth) {
                    bgClass = 'bg-slate-50/40 text-slate-500 border-transparent'
                  } else if (cell.isTargetDate) {
                    bgClass =
                      'bg-sky-700 text-white border-sky-800 font-extrabold ring-2 ring-sky-300'
                  } else if (cell.isBaseDate) {
                    bgClass =
                      'bg-slate-800 text-white border-slate-900 font-extrabold'
                  } else if (!cell.isBusinessDay) {
                    bgClass = cell.isInHighlightRange
                      ? 'bg-rose-100/90 text-rose-800 border-rose-200'
                      : 'bg-rose-50/70 text-rose-700 border-rose-100'
                  } else if (cell.isInHighlightRange) {
                    bgClass =
                      'bg-sky-50 text-sky-950 border-sky-300 font-bold'
                  }

                  return (
                    <div
                      key={cell.iso}
                      title={
                        cell.holidayLabel
                          ? `${cell.iso}: ${cell.holidayLabel}`
                          : cell.stepNumber
                            ? `${cell.iso}: ${cell.stepNumber}営業日目`
                            : cell.iso
                      }
                      className={`relative flex h-9 flex-col items-center justify-center rounded-lg border text-xs tabular-nums transition ${bgClass}`}
                    >
                      <span>{cell.day}</span>
                      {cell.inCurrentMonth && (
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 h-1 w-1 rounded-full ${
                            cell.isTargetDate || cell.isBaseDate
                              ? 'bg-white'
                              : cell.holidayLabel
                                ? 'bg-rose-500'
                                : cell.stepNumber
                                  ? 'bg-sky-600'
                                  : 'bg-transparent'
                          }`}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* 凡例 */}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-800" aria-hidden="true" />
                基準/締め日
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-sky-700" aria-hidden="true" />
                目標/期日
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs border border-sky-300 bg-sky-50" aria-hidden="true" />
                対象営業日
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs border border-rose-200 bg-rose-50" aria-hidden="true" />
                休業日
              </span>
            </div>

            {/* 表示月の祝日・特別休業ピル一覧 */}
            {calendarGrid && calendarGrid.monthHolidays.length > 0 && (
              <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                <p className="text-[11px] font-bold text-slate-600">
                  表示月の祝日・特別休業日:
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {calendarGrid.monthHolidays.map((mh) => (
                    <span
                      key={mh.iso}
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        mh.kind === 'national-holiday'
                          ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-200/80'
                          : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/80'
                      }`}
                    >
                      {mh.day}日({mh.weekdayJa}) {mh.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 折りたたみ日別内訳テーブル */}
          {activeScheduleRows.length > 0 && (
            <details className="group rounded-xl border border-slate-200 bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-slate-800">
                <span>
                  日別カウント内訳を確認（全{activeScheduleRows.length}日）
                </span>
                <span className="text-[11px] text-sky-700 group-open:hidden">
                  一覧を開く
                </span>
                <span className="hidden text-[11px] text-slate-500 group-open:inline">
                  閉じる
                </span>
              </summary>
              <div className="max-h-64 overflow-y-auto border-t border-slate-200">
                <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 font-bold text-slate-700">
                    <tr>
                      <th className="px-3 py-1.5">日付</th>
                      <th className="px-2 py-1.5">判定</th>
                      <th className="px-3 py-1.5">カウント・休日理由</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeScheduleRows.slice(0, 180).map((row) => (
                      <tr
                        key={row.iso}
                        className={
                          row.isBusinessDay ? 'bg-white' : 'bg-rose-50/40'
                        }
                      >
                        <td className="px-3 py-1.5 font-mono whitespace-nowrap text-slate-800">
                          {row.iso}({row.weekdayJa})
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          {row.isBusinessDay ? (
                            <span className="font-bold text-sky-800">営業日</span>
                          ) : (
                            <span className="font-semibold text-rose-700">休業</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600">
                          {row.stepNumber !== null && row.stepNumber > 0
                            ? `${row.stepNumber}営業日目`
                            : row.reasons.join('・') || '基準日'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  )
}
