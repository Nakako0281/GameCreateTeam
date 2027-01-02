/**
 * 日本の営業日・稼働日数計算＆納期逆算・支払期日・和暦シミュレーター（純粋TSロジック）
 *
 * 設計原則:
 * 1. ローカルタイムゾーン依存の Date メソッド（new Date("YYYY-MM-DD"), getFullYear, setDate 等）を一切使用せず、
 *    { year, month, day } 整数構造体と Date.UTC ベースの整数通日（Epoch Days）のみで暦日演算を行う。
 * 2. 国民の祝日に関する法律（昭和23年法律第178号）第2条・第3条第2項（振替休日）・第3条第3項（国民の休日）、
 *    2019年皇室特例、2020〜2021年五輪特例、および国立天文台『暦要項』データ（2019〜2035年）に準拠する。
 * 3. サポート対象年（2019〜2035年）外の日付に対して祝日データ無しの誤計算（Silent Wrong Answer）を行わず、
 *    明確なバリデーションエラーを返す。
 */

export const HOLIDAY_MIN_YEAR = 2019
export const HOLIDAY_MAX_YEAR = 2035

/**
 * 2026年2月官報公示の国立天文台『令和9年（2027）暦要項』までが法的確定値。
 * 2028年以降の春分の日・秋分の日は天文学的推算値として注記を表示する。
 */
export const OFFICIAL_GAZETTE_CONFIRMED_YEAR = 2027

export const WAREKI_MIN_ISO = '1873-01-01'
export const WAREKI_MAX_ISO = '2099-12-31'

export const DEFAULT_BASE_DATE_ISO = '2026-12-01'
export const DEFAULT_RANGE_START_ISO = '2026-12-01'
export const DEFAULT_RANGE_END_ISO = '2026-12-31'

export const SAMPLE_SILVER_WEEK_SCENARIO = {
  baseDateIso: '2026-09-18',
  offsetDays: 5,
  rangeStartIso: '2026-09-01',
  rangeEndIso: '2026-09-30',
  transactionDateIso: '2026-11-20',
} as const

export type YearEndPreset = 'none' | 'bank' | 'government' | 'corporate'

export type HolidayKind =
  | 'statute'
  | 'substitute'
  | 'citizens'
  | 'imperial-special'

export interface JapaneseHolidayInfo {
  iso: string
  name: string
  kind: HolidayKind
  isEstimatedEquinox: boolean
}

export interface CalendarDate {
  year: number
  month: number
  day: number
}

export interface HolidayRuleConfig {
  yearEndPreset: YearEndPreset
  includeObon: boolean
  includeNationalHolidays: boolean
  closedWeekdays: number[] // 0 (日) 〜 6 (土)
  customHolidaysText: string
}

export interface CustomHolidayEntry {
  iso: string
  label: string
}

export interface ParsedCustomHolidays {
  map: Map<string, string>
  invalidEntries: string[]
}

export type DayStatusKind =
  | 'business'
  | 'regular-closed'
  | 'national-holiday'
  | 'company-closed'

export interface DayScheduleRow {
  iso: string
  warekiShort: string
  warekiFull: string
  weekdayIndex: number
  weekdayJa: string
  isBusinessDay: boolean
  primaryKind: DayStatusKind
  reasons: string[]
  nationalHolidayName: string | null
  companyHolidayName: string | null
  isEstimatedEquinox: boolean
  stepNumber: number | null // 1..N営業日目（該当する場合）
}

export interface OffsetCalculationParams {
  baseDateIso: string
  offsetDays: number
  includeStartDay: boolean
  rules: HolidayRuleConfig
}

export interface OffsetCalculationResult {
  ok: boolean
  error?: string
  baseDateIso?: string
  baseDateFormatted?: string
  baseWareki?: WarekiConversionResult
  targetDateIso?: string
  targetDateFormatted?: string
  targetWareki?: WarekiConversionResult
  offsetDays?: number
  includeStartDay?: boolean
  startDayAdjustedNote?: string | null
  calendarSpanDays?: number
  skippedTotalDays?: number
  skippedRegularClosedDays?: number
  skippedNationalHolidays?: { iso: string; weekdayJa: string; name: string }[]
  skippedCompanyHolidays?: { iso: string; weekdayJa: string; name: string }[]
  usesEstimatedEquinox?: boolean
  invalidCustomEntries?: string[]
  quoteCopyText?: string
  summaryCopyText?: string
  scheduleRows?: DayScheduleRow[]
}

export interface RangeCountParams {
  startDateIso: string
  endDateIso: string
  includeEndDate: boolean
  hoursPerDay: number
  rules: HolidayRuleConfig
}

export interface RangeCountResult {
  ok: boolean
  error?: string
  startDateIso?: string
  effectiveEndDateIso?: string
  endDateIso?: string
  includeEndDate?: boolean
  totalCalendarDays?: number
  businessDays?: number
  nonBusinessDays?: number
  regularClosedDays?: number
  nationalHolidayClosedDays?: number
  companyClosedDays?: number
  overlappingHolidayCount?: number
  hoursPerDay?: number
  totalWorkingHours?: number
  holidaysInPeriod?: { iso: string; weekdayJa: string; name: string; onRegularClosed: boolean }[]
  companyHolidaysInPeriod?: { iso: string; weekdayJa: string; name: string }[]
  usesEstimatedEquinox?: boolean
  invalidCustomEntries?: string[]
  summaryCopyText?: string
  scheduleRows?: DayScheduleRow[]
}

export type ClosingDayOption = 'end' | 10 | 15 | 20 | 25
export type PaymentDayOption = 'end' | 5 | 10 | 15 | 20 | 25
export type HolidayShiftMode = 'before' | 'after' | 'none'

export interface PaymentSiteParams {
  transactionDateIso: string
  closingDay: ClosingDayOption
  monthOffset: 0 | 1 | 2 | 3
  paymentDay: PaymentDayOption
  holidayShift: HolidayShiftMode
  rules: HolidayRuleConfig
}

export interface PaymentSiteResult {
  ok: boolean
  error?: string
  transactionDateIso?: string
  closingDateIso?: string
  closingDateFormatted?: string
  closingWareki?: WarekiConversionResult
  rawDueDateIso?: string
  rawDueDateFormatted?: string
  adjustedDueDateIso?: string
  adjustedDueDateFormatted?: string
  adjustedWareki?: WarekiConversionResult
  shiftedDays?: number
  shiftReasons?: string[]
  bankYearEndNotice?: string | null
  usesEstimatedEquinox?: boolean
  invalidCustomEntries?: string[]
  quoteCopyText?: string
}

export type EraKey = 'reiwa' | 'heisei' | 'showa' | 'taisho' | 'meiji'

export interface EraDefinition {
  key: EraKey
  name: string
  shortLetter: string
  startIso: string
  endIso: string | null
  baseYear: number // eraYear 1 = baseYear
}

export interface WarekiConversionResult {
  ok: boolean
  error?: string
  iso?: string
  year?: number
  month?: number
  day?: number
  weekdayIndex?: number
  weekdayJa?: string
  eraKey?: EraKey
  eraName?: string
  eraYear?: number
  eraYearText?: string
  warekiDateLabel?: string
  warekiWithWeekday?: string
  warekiShort?: string
  seirekiWithWeekday?: string
  fiscalYear?: number
  fiscalYearLabel?: string
  eraBoundaryNote?: string | null
}

export interface CalendarCell {
  iso: string
  day: number
  inCurrentMonth: boolean
  weekdayIndex: number
  isBusinessDay: boolean
  primaryKind: DayStatusKind
  holidayLabel: string | null
  isBaseDate: boolean
  isTargetDate: boolean
  isInHighlightRange: boolean
  stepNumber: number | null
}

export interface CalendarMonthData {
  year: number
  month: number
  eraHeaderLabel: string
  weeks: CalendarCell[][]
  monthHolidays: { iso: string; day: number; weekdayJa: string; label: string; kind: DayStatusKind }[]
}

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'] as const

export const ERA_DEFINITIONS: readonly EraDefinition[] = [
  {
    key: 'reiwa',
    name: '令和',
    shortLetter: 'R',
    startIso: '2019-05-01',
    endIso: null,
    baseYear: 2019,
  },
  {
    key: 'heisei',
    name: '平成',
    shortLetter: 'H',
    startIso: '1989-01-08',
    endIso: '2019-04-30',
    baseYear: 1989,
  },
  {
    key: 'showa',
    name: '昭和',
    shortLetter: 'S',
    startIso: '1926-12-25',
    endIso: '1989-01-07',
    baseYear: 1926,
  },
  {
    key: 'taisho',
    name: '大正',
    shortLetter: 'T',
    startIso: '1912-07-30',
    endIso: '1926-12-24',
    baseYear: 1912,
  },
  {
    key: 'meiji',
    name: '明治',
    shortLetter: 'M',
    startIso: '1873-01-01',
    endIso: '1912-07-29',
    baseYear: 1868,
  },
] as const

/**
 * 国立天文台『暦要項』および天文学的推算に基づく春分日・秋分日テーブル（2019〜2035年）
 * 2027年までは官報公示確定値、2028〜2035年は国立天文台発表の推算値。
 */
const EQUINOX_DAYS: Record<number, { vernal: number; autumnal: number }> = {
  2019: { vernal: 21, autumnal: 23 },
  2020: { vernal: 20, autumnal: 22 },
  2021: { vernal: 20, autumnal: 23 },
  2022: { vernal: 21, autumnal: 23 },
  2023: { vernal: 21, autumnal: 23 },
  2024: { vernal: 20, autumnal: 22 },
  2025: { vernal: 20, autumnal: 23 },
  2026: { vernal: 20, autumnal: 23 },
  2027: { vernal: 21, autumnal: 23 },
  2028: { vernal: 20, autumnal: 22 },
  2029: { vernal: 20, autumnal: 23 },
  2030: { vernal: 20, autumnal: 23 },
  2031: { vernal: 21, autumnal: 23 },
  2032: { vernal: 20, autumnal: 22 },
  2033: { vernal: 20, autumnal: 23 },
  2034: { vernal: 20, autumnal: 23 },
  2035: { vernal: 21, autumnal: 23 },
}

export function getDefaultHolidayRules(): HolidayRuleConfig {
  return {
    yearEndPreset: 'none',
    includeObon: false,
    includeNationalHolidays: true,
    closedWeekdays: [0, 6],
    customHolidaysText: '',
  }
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function getDaysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) return 0
  if (month === 2) return isLeapYear(year) ? 29 : 28
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30
  return 31
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function pad4(n: number): string {
  return String(n).padStart(4, '0')
}

export function formatIsoDate(d: CalendarDate): string {
  return `${pad4(d.year)}-${pad2(d.month)}-${pad2(d.day)}`
}

export function parseIsoDate(iso: string): CalendarDate | null {
  const trimmed = String(iso || '').trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!Number.isInteger(year) || year < 1873 || year > 2199) return null
  if (month < 1 || month > 12) return null
  const maxDay = getDaysInMonth(year, month)
  if (day < 1 || day > maxDay) return null
  return { year, month, day }
}

export function toEpochDays(d: CalendarDate): number {
  return Math.trunc(Date.UTC(d.year, d.month - 1, d.day) / 86_400_000)
}

export function fromEpochDays(epochDays: number): CalendarDate {
  const dt = new Date(epochDays * 86_400_000)
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  }
}

export function addCalendarDays(d: CalendarDate, deltaDays: number): CalendarDate {
  return fromEpochDays(toEpochDays(d) + deltaDays)
}

export function getDayOfWeek(d: CalendarDate): number {
  // 1970-01-01 (epochDays = 0) は木曜日 (4)
  return (((toEpochDays(d) + 4) % 7) + 7) % 7
}

export function getWeekdayJa(d: CalendarDate): string {
  return WEEKDAY_JA[getDayOfWeek(d)]
}

export function formatJapaneseDate(d: CalendarDate, withWeekday = true): string {
  const base = `${d.year}年${d.month}月${d.day}日`
  return withWeekday ? `${base}（${getWeekdayJa(d)}）` : base
}

/**
 * 実行環境のローカルタイムゾーン設定に依存せず、常に Asia/Tokyo（JST）基準の今日の日付を返す。
 */
export function getJstTodayIso(nowMs: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs))
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const month = parts.find((p) => p.type === 'month')?.value ?? '12'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

export interface InitialDates {
  today: string
  monthStart: string
  monthEnd: string
  reiwa: { year: string; month: string; day: string }
}

/** 画面を開いたときと「初期値に戻す」で使う日付。固定の年月にすると、月が変わるたびに古くなる（L-46）。 */
export function getInitialDates(todayIso: string = getJstTodayIso()): InitialDates {
  const { year, month, day } = parseIsoDate(todayIso) ?? { year: 2026, month: 12, day: 1 }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    today: formatIsoDate({ year, month, day }),
    monthStart: formatIsoDate({ year, month, day: 1 }),
    monthEnd: formatIsoDate({ year, month, day: lastDay }),
    reiwa: { year: String(year - 2018), month: String(month), day: String(day) },
  }
}

function getNthMonday(year: number, month: number, nth: number): number {
  const firstDow = getDayOfWeek({ year, month, day: 1 })
  const firstMonday = 1 + ((1 - firstDow + 7) % 7)
  return firstMonday + (nth - 1) * 7
}

const holidayYearCache = new Map<number, Map<string, JapaneseHolidayInfo>>()

/**
 * 指定年（2019〜2035年）の国民の祝日・振替休日・国民の休日一覧を生成する。
 */
export function getJapaneseHolidaysForYear(
  year: number
): Map<string, JapaneseHolidayInfo> {
  if (year < HOLIDAY_MIN_YEAR || year > HOLIDAY_MAX_YEAR) {
    throw new RangeError(
      `祝日データのサポート範囲外です（対応年: ${HOLIDAY_MIN_YEAR}年〜${HOLIDAY_MAX_YEAR}年、指定: ${year}年）`
    )
  }

  const cached = holidayYearCache.get(year)
  if (cached) return cached

  const equinox = EQUINOX_DAYS[year]
  const isEstimatedYear = year > OFFICIAL_GAZETTE_CONFIRMED_YEAR
  const result = new Map<string, JapaneseHolidayInfo>()

  const putHoliday = (
    month: number,
    day: number,
    name: string,
    kind: HolidayKind,
    isEstimatedEquinox = false
  ) => {
    const iso = formatIsoDate({ year, month, day })
    result.set(iso, { iso, name, kind, isEstimatedEquinox })
  }

  // Step 1: 国民の祝日（第2条）および皇室・五輪特例法による祝日を確定
  putHoliday(1, 1, '元日', 'statute')
  putHoliday(1, getNthMonday(year, 1, 2), '成人の日', 'statute')
  putHoliday(2, 11, '建国記念の日', 'statute')

  // 天皇誕生日（2019年は不在、2020年以降は2月23日）
  if (year >= 2020) {
    putHoliday(2, 23, '天皇誕生日', 'statute')
  }

  putHoliday(3, equinox.vernal, '春分の日', 'statute', isEstimatedYear)
  putHoliday(4, 29, '昭和の日', 'statute')
  putHoliday(5, 3, '憲法記念日', 'statute')
  putHoliday(5, 4, 'みどりの日', 'statute')
  putHoliday(5, 5, 'こどもの日', 'statute')

  if (year === 2019) {
    putHoliday(5, 1, '天皇の即位の日', 'imperial-special')
    putHoliday(10, 22, '即位礼正殿の儀', 'imperial-special')
  }

  // 海の日・山の日・スポーツの日（2020・2021年五輪特例対応）
  if (year === 2020) {
    putHoliday(7, 23, '海の日', 'statute')
    putHoliday(7, 24, 'スポーツの日', 'statute')
    putHoliday(8, 10, '山の日', 'statute')
  } else if (year === 2021) {
    putHoliday(7, 22, '海の日', 'statute')
    putHoliday(7, 23, 'スポーツの日', 'statute')
    putHoliday(8, 8, '山の日', 'statute')
  } else {
    putHoliday(7, getNthMonday(year, 7, 3), '海の日', 'statute')
    putHoliday(8, 11, '山の日', 'statute')
    putHoliday(10, getNthMonday(year, 10, 2), 'スポーツの日', 'statute')
  }

  putHoliday(9, getNthMonday(year, 9, 3), '敬老の日', 'statute')
  putHoliday(9, equinox.autumnal, '秋分の日', 'statute', isEstimatedYear)
  putHoliday(11, 3, '文化の日', 'statute')
  putHoliday(11, 23, '勤労感謝の日', 'statute')

  // Step 1時点の「国民の祝日（および祝日扱い特例日）」セットを保持
  const baseNationalHolidayIsos = new Set<string>(result.keys())

  // Step 2: 祝日法第3条第2項「振替休日」（国民の祝日が日曜に当たるとき、その後の最も近い国民の祝日でない日）
  const sortedBaseIsos = Array.from(baseNationalHolidayIsos).sort()
  for (const holidayIso of sortedBaseIsos) {
    const parsed = parseIsoDate(holidayIso)!
    if (getDayOfWeek(parsed) !== 0) continue

    const sourceHoliday = result.get(holidayIso)!
    let probeEpoch = toEpochDays(parsed) + 1
    while (true) {
      const probeDate = fromEpochDays(probeEpoch)
      if (probeDate.year !== year) break
      const probeIso = formatIsoDate(probeDate)
      if (!result.has(probeIso)) {
        result.set(probeIso, {
          iso: probeIso,
          name: `振替休日（${sourceHoliday.name}）`,
          kind: 'substitute',
          isEstimatedEquinox: sourceHoliday.isEstimatedEquinox,
        })
        break
      }
      probeEpoch += 1
    }
  }

  // Step 3: 祝日法第3条第3項「国民の休日」（前後を「国民の祝日」に挟まれた祝日でない平日）
  // ※ baseNationalHolidayIsos のみを前後判定に使うため、振替休日と祝日に挟まれた平日は対象外となる
  const jan1Epoch = toEpochDays({ year, month: 1, day: 1 })
  const dec31Epoch = toEpochDays({ year, month: 12, day: 31 })

  for (let ep = jan1Epoch + 1; ep <= dec31Epoch - 1; ep++) {
    const cur = fromEpochDays(ep)
    const curIso = formatIsoDate(cur)
    if (result.has(curIso)) continue
    if (getDayOfWeek(cur) === 0) continue

    const prevIso = formatIsoDate(fromEpochDays(ep - 1))
    const nextIso = formatIsoDate(fromEpochDays(ep + 1))
    if (baseNationalHolidayIsos.has(prevIso) && baseNationalHolidayIsos.has(nextIso)) {
      const prevInfo = result.get(prevIso)
      const nextInfo = result.get(nextIso)
      const inheritsEstimate = Boolean(
        prevInfo?.isEstimatedEquinox || nextInfo?.isEstimatedEquinox
      )
      result.set(curIso, {
        iso: curIso,
        name: '国民の休日',
        kind: 'citizens',
        isEstimatedEquinox: inheritsEstimate,
      })
    }
  }

  holidayYearCache.set(year, result)
  return result
}

/**
 * 独自休業日テキストを解析し、日付ISO → ラベルのMapと無効行リストを返す。
 * 対応書式:
 * - 2026-08-14
 * - 2026-08-14 創立記念日
 * - 2026-08-12..2026-08-16 夏季特別休暇
 * - 2026-08-12~2026-08-16
 */
export function parseCustomHolidaysText(text: string): ParsedCustomHolidays {
  const map = new Map<string, string>()
  const invalidEntries: string[] = []
  if (!text || !text.trim()) {
    return { map, invalidEntries }
  }

  const tokens = text
    .split(/[\r\n,、]+/)
    .map((line) => line.trim())
    .filter(Boolean)

  for (const token of tokens) {
    const rangeMatch =
      /^(\d{4}-\d{2}-\d{2})\s*(?:\.\.|~|～)\s*(\d{4}-\d{2}-\d{2})(?:\s+(.+))?$/.exec(
        token
      )
    if (rangeMatch) {
      const start = parseIsoDate(rangeMatch[1])
      const end = parseIsoDate(rangeMatch[2])
      const customLabel = (rangeMatch[3] || '独自休業日').trim().slice(0, 40)
      if (!start || !end) {
        invalidEntries.push(token)
        continue
      }
      const startEp = toEpochDays(start)
      const endEp = toEpochDays(end)
      if (endEp < startEp || endEp - startEp > 366) {
        invalidEntries.push(token)
        continue
      }
      for (let ep = startEp; ep <= endEp; ep++) {
        map.set(formatIsoDate(fromEpochDays(ep)), customLabel)
      }
      continue
    }

    const singleMatch = /^(\d{4}-\d{2}-\d{2})(?:\s+(.+))?$/.exec(token)
    if (singleMatch) {
      const parsed = parseIsoDate(singleMatch[1])
      if (!parsed) {
        invalidEntries.push(token)
        continue
      }
      const customLabel = (singleMatch[2] || '独自休業日').trim().slice(0, 40)
      map.set(singleMatch[1], customLabel)
      continue
    }

    invalidEntries.push(token)
  }

  return { map, invalidEntries }
}

function getPresetCompanyHolidayLabel(
  d: CalendarDate,
  rules: HolidayRuleConfig
): string | null {
  const { month, day } = d

  if (rules.yearEndPreset === 'bank') {
    if ((month === 12 && day === 31) || (month === 1 && day >= 1 && day <= 3)) {
      return '銀行休業日（年末年始）'
    }
  } else if (rules.yearEndPreset === 'government') {
    if ((month === 12 && day >= 29) || (month === 1 && day >= 1 && day <= 3)) {
      return '年末年始休日（官公庁基準）'
    }
  } else if (rules.yearEndPreset === 'corporate') {
    if ((month === 12 && day >= 29) || (month === 1 && day >= 1 && day <= 4)) {
      return '年末年始休業（企業慣行）'
    }
  }

  if (rules.includeObon && month === 8 && day >= 13 && day <= 15) {
    return 'お盆休業（8/13〜8/15）'
  }

  return null
}

function validateRulesCommon(rules: HolidayRuleConfig): string | null {
  const uniqueWeekdays = new Set(
    rules.closedWeekdays.filter((w) => Number.isInteger(w) && w >= 0 && w <= 6)
  )
  if (uniqueWeekdays.size >= 7) {
    return 'すべての曜日（月〜日）が定休日に設定されているため、営業日が存在しません。少なくとも1つ以上の営業曜日を残してください。'
  }
  return null
}

function evaluateSingleDay(
  d: CalendarDate,
  rules: HolidayRuleConfig,
  customMap: Map<string, string>,
  closedWeekdaySet: Set<number>
): Omit<DayScheduleRow, 'stepNumber'> {
  const iso = formatIsoDate(d)
  const weekdayIndex = getDayOfWeek(d)
  const weekdayJa = WEEKDAY_JA[weekdayIndex]
  const wareki = convertIsoToWareki(iso)

  const isRegularClosed = closedWeekdaySet.has(weekdayIndex)
  const holidaysMap = getJapaneseHolidaysForYear(d.year)
  const holidayInfo = rules.includeNationalHolidays
    ? holidaysMap.get(iso) ?? null
    : null

  const presetLabel = getPresetCompanyHolidayLabel(d, rules)
  const customLabel = customMap.get(iso) ?? null
  const companyHolidayName = customLabel ?? presetLabel

  const reasons: string[] = []
  if (isRegularClosed) reasons.push(`定休日（${weekdayJa}曜）`)
  if (holidayInfo) reasons.push(holidayInfo.name)
  if (companyHolidayName) reasons.push(companyHolidayName)

  // 排他的な主分類: 定休日 > 祝日・休日 > 独自/年末年始休業 > 営業日
  let primaryKind: DayStatusKind = 'business'
  if (isRegularClosed) {
    primaryKind = 'regular-closed'
  } else if (holidayInfo) {
    primaryKind = 'national-holiday'
  } else if (companyHolidayName) {
    primaryKind = 'company-closed'
  }

  return {
    iso,
    warekiShort: wareki.warekiShort ?? iso,
    warekiFull: wareki.warekiDateLabel ?? iso,
    weekdayIndex,
    weekdayJa,
    isBusinessDay: primaryKind === 'business',
    primaryKind,
    reasons,
    nationalHolidayName: holidayInfo?.name ?? null,
    companyHolidayName,
    isEstimatedEquinox: Boolean(holidayInfo?.isEstimatedEquinox),
  }
}

function buildFiscalYearLabel(year: number, month: number): {
  fiscalYear: number
  fiscalYearLabel: string
} {
  const fiscalYear = month >= 4 ? year : year - 1
  if (fiscalYear === 2019) {
    return {
      fiscalYear,
      fiscalYearLabel: '2019年度（平成31年度／令和元年度）',
    }
  }
  if (fiscalYear === 1989) {
    return {
      fiscalYear,
      fiscalYearLabel: '1989年度（昭和64年度／平成元年度）',
    }
  }
  const fyStartIso = `${pad4(fiscalYear)}-04-01`
  for (const era of ERA_DEFINITIONS) {
    if (fyStartIso >= era.startIso && (!era.endIso || fyStartIso <= era.endIso)) {
      const eraYear = fiscalYear - era.baseYear + 1
      const eraYearText = eraYear === 1 ? '元' : String(eraYear)
      return {
        fiscalYear,
        fiscalYearLabel: `${fiscalYear}年度（${era.name}${eraYearText}年度）`,
      }
    }
  }
  return {
    fiscalYear,
    fiscalYearLabel: `${fiscalYear}年度`,
  }
}

/**
 * 西暦（YYYY-MM-DD）から和暦（明治6年〜令和）・曜日・会計年度へ厳密変換する。
 */
export function convertIsoToWareki(iso: string): WarekiConversionResult {
  const parsed = parseIsoDate(iso)
  if (!parsed) {
    return {
      ok: false,
      error: '有効な日付（YYYY-MM-DD形式・実在する暦日）を入力してください。',
    }
  }

  const normalizedIso = formatIsoDate(parsed)
  if (normalizedIso < WAREKI_MIN_ISO || normalizedIso > WAREKI_MAX_ISO) {
    return {
      ok: false,
      error: `和暦変換はグレゴリオ暦導入後の ${WAREKI_MIN_ISO}（明治6年1月1日）〜 ${WAREKI_MAX_ISO} に対応しています。`,
    }
  }

  const matchedEra = ERA_DEFINITIONS.find(
    (era) =>
      normalizedIso >= era.startIso &&
      (!era.endIso || normalizedIso <= era.endIso)
  )
  if (!matchedEra) {
    return {
      ok: false,
      error: '対応する元号が見つかりません。',
    }
  }

  const eraYear = parsed.year - matchedEra.baseYear + 1
  const eraYearText = eraYear === 1 ? '元年' : `${eraYear}年`
  const shortYear = eraYear === 1 ? '1' : String(eraYear)
  const weekdayIndex = getDayOfWeek(parsed)
  const weekdayJa = WEEKDAY_JA[weekdayIndex]
  const warekiDateLabel = `${matchedEra.name}${eraYearText}${parsed.month}月${parsed.day}日`
  const { fiscalYear, fiscalYearLabel } = buildFiscalYearLabel(
    parsed.year,
    parsed.month
  )

  return {
    ok: true,
    iso: normalizedIso,
    year: parsed.year,
    month: parsed.month,
    day: parsed.day,
    weekdayIndex,
    weekdayJa,
    eraKey: matchedEra.key,
    eraName: matchedEra.name,
    eraYear,
    eraYearText,
    warekiDateLabel,
    warekiWithWeekday: `${warekiDateLabel}（${weekdayJa}）`,
    warekiShort: `${matchedEra.shortLetter}${shortYear}.${parsed.month}.${parsed.day}`,
    seirekiWithWeekday: formatJapaneseDate(parsed, true),
    fiscalYear,
    fiscalYearLabel,
    eraBoundaryNote: null,
  }
}

/**
 * 和暦（元号＋年［数値または「元」］＋月＋日）から西暦・実元号・会計年度へ変換する。
 * 契約書・公的書類に見られる改元後延長表記（例：平成35年6月1日）も実日付へ換算し注記を添える。
 */
export function convertWarekiToIso(
  eraKey: EraKey,
  eraYearInput: string | number,
  month: number,
  day: number
): WarekiConversionResult {
  const era = ERA_DEFINITIONS.find((e) => e.key === eraKey)
  if (!era) {
    return { ok: false, error: '元号の指定が不正です。' }
  }

  const rawYearStr = String(eraYearInput ?? '')
    .trim()
    .replace(/年$/, '')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))

  let eraYearNum: number
  if (rawYearStr === '元') {
    eraYearNum = 1
  } else if (/^\d{1,3}$/.test(rawYearStr)) {
    eraYearNum = Number(rawYearStr)
  } else {
    return {
      ok: false,
      error: '和暦の年には正の整数または「元」を入力してください。',
    }
  }

  if (eraYearNum < 1) {
    return { ok: false, error: '和暦の年は1年（元年）以上を指定してください。' }
  }

  const westernYear = era.baseYear + eraYearNum - 1
  if (westernYear < 1873 || westernYear > 2099) {
    return {
      ok: false,
      error: '明治6年（1873年）〜2099年の範囲で指定してください。',
    }
  }

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { ok: false, error: '月は1〜12の範囲で指定してください。' }
  }

  const maxDay = getDaysInMonth(westernYear, month)
  if (!Number.isInteger(day) || day < 1 || day > maxDay) {
    return {
      ok: false,
      error: `${westernYear}年${month}月に「${day}日」は存在しません（月末は${maxDay}日です）。`,
    }
  }

  const iso = formatIsoDate({ year: westernYear, month, day })
  const canonical = convertIsoToWareki(iso)
  if (!canonical.ok) return canonical

  let eraBoundaryNote: string | null = null
  if (canonical.eraKey !== era.key) {
    if (iso < era.startIso) {
      eraBoundaryNote = `${era.name}への改元施行日（${era.startIso}）より前の日付のため、実際は「${canonical.warekiDateLabel}」となります。`
    } else if (era.endIso && iso > era.endIso) {
      eraBoundaryNote = `${era.name}は ${era.endIso} で終了しているため、実際は「${canonical.warekiDateLabel}」に該当します。`
    }
  }

  return {
    ...canonical,
    eraBoundaryNote,
  }
}

function buildHolidayRuleSummaryLabel(rules: HolidayRuleConfig): string {
  const parts: string[] = []
  const closedNames = rules.closedWeekdays
    .slice()
    .sort((a, b) => a - b)
    .map((w) => WEEKDAY_JA[w])
  if (closedNames.length === 2 && closedNames.includes('日') && closedNames.includes('土')) {
    parts.push('土日')
  } else if (closedNames.length > 0) {
    parts.push(`${closedNames.join('・')}曜定休`)
  } else {
    parts.push('定休曜日なし')
  }

  if (rules.includeNationalHolidays) {
    parts.push('祝休日')
  }
  if (rules.yearEndPreset === 'bank') {
    parts.push('年末年始(12/31-1/3)')
  } else if (rules.yearEndPreset === 'government') {
    parts.push('年末年始(12/29-1/3)')
  } else if (rules.yearEndPreset === 'corporate') {
    parts.push('年末年始(12/29-1/4)')
  }
  if (rules.includeObon) {
    parts.push('お盆(8/13-8/15)')
  }
  if (rules.customHolidaysText.trim()) {
    parts.push('独自休業日')
  }
  return parts.join('・')
}

/**
 * モード1: 営業日加算・納期逆算（基準日から ±N 営業日）
 */
export function calculateBusinessDayOffset(
  params: OffsetCalculationParams
): OffsetCalculationResult {
  const { baseDateIso, offsetDays, includeStartDay, rules } = params

  const ruleErr = validateRulesCommon(rules)
  if (ruleErr) return { ok: false, error: ruleErr }

  const baseDate = parseIsoDate(baseDateIso)
  if (!baseDate) {
    return {
      ok: false,
      error: '基準日に有効な日付（YYYY-MM-DD）を入力してください。',
    }
  }

  if (baseDate.year < HOLIDAY_MIN_YEAR || baseDate.year > HOLIDAY_MAX_YEAR) {
    return {
      ok: false,
      error: `営業日・祝日計算は ${HOLIDAY_MIN_YEAR}年〜${HOLIDAY_MAX_YEAR}年に対応しています（指定年: ${baseDate.year}年）。`,
    }
  }

  if (!Number.isInteger(offsetDays) || Math.abs(offsetDays) > 2500) {
    return {
      ok: false,
      error: '営業日数は -2500 〜 +2500 の整数で指定してください。',
    }
  }

  const customParsed = parseCustomHolidaysText(rules.customHolidaysText)
  const closedWeekdaySet = new Set(rules.closedWeekdays)

  const direction: 1 | -1 = offsetDays >= 0 ? 1 : -1
  const requiredSteps = Math.abs(offsetDays)
  const baseEpoch = toEpochDays(baseDate)

  let startDayAdjustedNote: string | null = null
  let targetEpoch = baseEpoch
  const stepMap = new Map<string, number>()

  const MAX_PROBE_DAYS = 6200

  try {
    if (requiredSteps === 0) {
      const baseEval = evaluateSingleDay(
        baseDate,
        rules,
        customParsed.map,
        closedWeekdaySet
      )
      if (baseEval.isBusinessDay) {
        targetEpoch = baseEpoch
        stepMap.set(baseEval.iso, 0)
      } else {
        let probe = baseEpoch
        let guard = 0
        while (guard < MAX_PROBE_DAYS) {
          probe += 1
          guard += 1
          const d = fromEpochDays(probe)
          const ev = evaluateSingleDay(d, rules, customParsed.map, closedWeekdaySet)
          if (ev.isBusinessDay) {
            targetEpoch = probe
            stepMap.set(ev.iso, 0)
            startDayAdjustedNote = `基準日（${formatJapaneseDate(baseDate)}）が休業日のため、直後の営業日である ${formatJapaneseDate(d)} を表示しています。`
            break
          }
        }
      }
    } else if (includeStartDay) {
      const baseEval = evaluateSingleDay(
        baseDate,
        rules,
        customParsed.map,
        closedWeekdaySet
      )
      let counted = 0
      let probe = baseEpoch
      let firstBusinessDate: CalendarDate | null = null

      if (baseEval.isBusinessDay) {
        counted = 1
        stepMap.set(baseEval.iso, 1)
        firstBusinessDate = baseDate
        targetEpoch = baseEpoch
      }

      let guard = 0
      while (counted < requiredSteps) {
        probe += direction
        guard += 1
        if (guard > MAX_PROBE_DAYS) {
          return {
            ok: false,
            error: '探索上限を超えました。休業日設定を見直してください。',
          }
        }
        const d = fromEpochDays(probe)
        const ev = evaluateSingleDay(d, rules, customParsed.map, closedWeekdaySet)
        if (ev.isBusinessDay) {
          counted += 1
          stepMap.set(ev.iso, counted)
          if (!firstBusinessDate) {
            firstBusinessDate = d
          }
          targetEpoch = probe
        }
      }

      if (!baseEval.isBusinessDay && firstBusinessDate) {
        startDayAdjustedNote = `基準日（${formatJapaneseDate(baseDate)}）が休業日のため、${direction > 0 ? '翌' : '前'}営業日の ${formatJapaneseDate(firstBusinessDate)} を1営業日目として計算しました。`
      }
    } else {
      let counted = 0
      let probe = baseEpoch
      let guard = 0
      while (counted < requiredSteps) {
        probe += direction
        guard += 1
        if (guard > MAX_PROBE_DAYS) {
          return {
            ok: false,
            error: '探索上限を超えました。休業日設定を見直してください。',
          }
        }
        const d = fromEpochDays(probe)
        const ev = evaluateSingleDay(d, rules, customParsed.map, closedWeekdaySet)
        if (ev.isBusinessDay) {
          counted += 1
          stepMap.set(ev.iso, counted)
          targetEpoch = probe
        }
      }
    }

    // 基準日〜目標日の区間スケジュールと除外休日内訳を構築
    const minEp = Math.min(baseEpoch, targetEpoch)
    const maxEp = Math.max(baseEpoch, targetEpoch)
    const scheduleRows: DayScheduleRow[] = []
    let skippedRegularClosedDays = 0
    const skippedNationalHolidays: { iso: string; weekdayJa: string; name: string }[] = []
    const skippedCompanyHolidays: { iso: string; weekdayJa: string; name: string }[] = []
    let usesEstimatedEquinox = false

    for (let ep = minEp; ep <= maxEp; ep++) {
      const d = fromEpochDays(ep)
      const ev = evaluateSingleDay(d, rules, customParsed.map, closedWeekdaySet)
      const stepNumber = stepMap.get(ev.iso) ?? null
      scheduleRows.push({ ...ev, stepNumber })

      if (d.year > OFFICIAL_GAZETTE_CONFIRMED_YEAR) {
        usesEstimatedEquinox = true
      }

      // 初日不算入時の基準日自身は「スキップした休日」には含めない（混乱防止）
      const isExcludedBaseDay = !includeStartDay && ep === baseEpoch && requiredSteps > 0
      if (!isExcludedBaseDay && !ev.isBusinessDay) {
        if (ev.primaryKind === 'regular-closed') {
          skippedRegularClosedDays += 1
        }
        if (ev.nationalHolidayName) {
          skippedNationalHolidays.push({
            iso: ev.iso,
            weekdayJa: ev.weekdayJa,
            name: ev.nationalHolidayName,
          })
        }
        if (ev.companyHolidayName && !ev.nationalHolidayName) {
          skippedCompanyHolidays.push({
            iso: ev.iso,
            weekdayJa: ev.weekdayJa,
            name: ev.companyHolidayName,
          })
        }
      }
    }

    const targetDate = fromEpochDays(targetEpoch)
    const targetIso = formatIsoDate(targetDate)
    const baseWareki = convertIsoToWareki(formatIsoDate(baseDate))
    const targetWareki = convertIsoToWareki(targetIso)
    const skippedTotalDays = scheduleRows.filter((r, idx) => {
      const ep = minEp + idx
      const isExcludedBaseDay = !includeStartDay && ep === baseEpoch && requiredSteps > 0
      return !isExcludedBaseDay && !r.isBusinessDay
    }).length

    const ruleSummary = buildHolidayRuleSummaryLabel(rules)
    const dirLabel =
      offsetDays > 0
        ? `${offsetDays}営業日後`
        : offsetDays < 0
          ? `${Math.abs(offsetDays)}営業日前（逆算）`
          : '0営業日（当営業日）'
    const modeLabel = includeStartDay ? '基準日当日算入' : '初日不算入'

    const quoteCopyText = `${formatJapaneseDate(targetDate)}［${targetWareki.warekiDateLabel}］ ※基準日 ${formatJapaneseDate(baseDate)} より${dirLabel}（${modeLabel}／${ruleSummary}除く）`

    const holidayHighlightNames = [
      ...skippedNationalHolidays.map((h) => `${h.iso.slice(5)}(${h.weekdayJa}) ${h.name}`),
      ...skippedCompanyHolidays.map((c) => `${c.iso.slice(5)}(${c.weekdayJa}) ${c.name}`),
    ]
    const skippedDetail =
      skippedTotalDays === 0
        ? '除外休日なし'
        : `除外休日 計${skippedTotalDays}日（定休日${skippedRegularClosedDays}日${holidayHighlightNames.length > 0 ? ` / ${holidayHighlightNames.slice(0, 6).join('・')}${holidayHighlightNames.length > 6 ? ' ほか' : ''}` : ''}）`

    const summaryCopyText = `基準日 ${baseDateIso}(${getWeekdayJa(baseDate)}) [${modeLabel}] → ${dirLabel}: ${targetIso}(${getWeekdayJa(targetDate)}) / ${targetWareki.warekiDateLabel}（${skippedDetail}）`

    return {
      ok: true,
      baseDateIso: formatIsoDate(baseDate),
      baseDateFormatted: formatJapaneseDate(baseDate),
      baseWareki,
      targetDateIso: targetIso,
      targetDateFormatted: formatJapaneseDate(targetDate),
      targetWareki,
      offsetDays,
      includeStartDay,
      startDayAdjustedNote,
      calendarSpanDays: maxEp - minEp + 1,
      skippedTotalDays,
      skippedRegularClosedDays,
      skippedNationalHolidays,
      skippedCompanyHolidays,
      usesEstimatedEquinox,
      invalidCustomEntries: customParsed.invalidEntries,
      quoteCopyText,
      summaryCopyText,
      scheduleRows,
    }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : '計算対象の年がサポート範囲（2019〜2035年）を超えました。',
    }
  }
}

/**
 * モード2: 期間内の営業日数・休日内訳・稼働時間カウント
 */
export function countBusinessDaysInRange(
  params: RangeCountParams
): RangeCountResult {
  const { startDateIso, endDateIso, includeEndDate, hoursPerDay, rules } = params

  const ruleErr = validateRulesCommon(rules)
  if (ruleErr) return { ok: false, error: ruleErr }

  const startDate = parseIsoDate(startDateIso)
  const endDate = parseIsoDate(endDateIso)
  if (!startDate || !endDate) {
    return {
      ok: false,
      error: '開始日と終了日に有効な日付（YYYY-MM-DD）を入力してください。',
    }
  }

  if (
    startDate.year < HOLIDAY_MIN_YEAR ||
    startDate.year > HOLIDAY_MAX_YEAR ||
    endDate.year < HOLIDAY_MIN_YEAR ||
    endDate.year > HOLIDAY_MAX_YEAR
  ) {
    return {
      ok: false,
      error: `営業日・祝日計算は ${HOLIDAY_MIN_YEAR}年〜${HOLIDAY_MAX_YEAR}年に対応しています。`,
    }
  }

  if (!Number.isFinite(hoursPerDay) || hoursPerDay <= 0 || hoursPerDay > 24) {
    return {
      ok: false,
      error: '1日あたりの所定労働時間は 0.25〜24 時間の範囲で入力してください。',
    }
  }

  const startEp = toEpochDays(startDate)
  const rawEndEp = toEpochDays(endDate)
  if (rawEndEp < startEp) {
    return {
      ok: false,
      error: '終了日は開始日以降の日付を指定してください。',
    }
  }

  const effectiveEndEp = includeEndDate ? rawEndEp : rawEndEp - 1
  if (effectiveEndEp - startEp > 3700) {
    return {
      ok: false,
      error: '一度に集計できる期間は最大10年（約3,700日）までです。',
    }
  }

  const customParsed = parseCustomHolidaysText(rules.customHolidaysText)
  const closedWeekdaySet = new Set(rules.closedWeekdays)

  const scheduleRows: DayScheduleRow[] = []
  let businessDays = 0
  let regularClosedDays = 0
  let nationalHolidayClosedDays = 0
  let companyClosedDays = 0
  let overlappingHolidayCount = 0
  let usesEstimatedEquinox = false

  const holidaysInPeriod: {
    iso: string
    weekdayJa: string
    name: string
    onRegularClosed: boolean
  }[] = []
  const companyHolidaysInPeriod: {
    iso: string
    weekdayJa: string
    name: string
  }[] = []

  for (let ep = startEp; ep <= effectiveEndEp; ep++) {
    const d = fromEpochDays(ep)
    if (d.year > OFFICIAL_GAZETTE_CONFIRMED_YEAR) {
      usesEstimatedEquinox = true
    }

    const ev = evaluateSingleDay(d, rules, customParsed.map, closedWeekdaySet)
    let stepNumber: number | null = null

    if (ev.primaryKind === 'business') {
      businessDays += 1
      stepNumber = businessDays
    } else if (ev.primaryKind === 'regular-closed') {
      regularClosedDays += 1
      if (ev.nationalHolidayName) {
        overlappingHolidayCount += 1
      }
    } else if (ev.primaryKind === 'national-holiday') {
      nationalHolidayClosedDays += 1
    } else if (ev.primaryKind === 'company-closed') {
      companyClosedDays += 1
    }

    if (ev.nationalHolidayName) {
      holidaysInPeriod.push({
        iso: ev.iso,
        weekdayJa: ev.weekdayJa,
        name: ev.nationalHolidayName,
        onRegularClosed: ev.primaryKind === 'regular-closed',
      })
    }
    if (ev.companyHolidayName) {
      companyHolidaysInPeriod.push({
        iso: ev.iso,
        weekdayJa: ev.weekdayJa,
        name: ev.companyHolidayName,
      })
    }

    scheduleRows.push({ ...ev, stepNumber })
  }

  const totalCalendarDays = Math.max(0, effectiveEndEp - startEp + 1)
  const nonBusinessDays =
    regularClosedDays + nationalHolidayClosedDays + companyClosedDays
  const totalWorkingHours = Number((businessDays * hoursPerDay).toFixed(2))
  const effectiveEndIso =
    effectiveEndEp >= startEp
      ? formatIsoDate(fromEpochDays(effectiveEndEp))
      : formatIsoDate(startDate)

  const summaryCopyText = `期間: ${formatIsoDate(startDate)} 〜 ${ formatIsoDate(endDate) }${includeEndDate ? '（両端含む）' : '（終了日除く）'}｜総暦日数 ${totalCalendarDays}日 / 営業日 ${businessDays}日（${hoursPerDay}h換算: ${totalWorkingHours}時間） / 休日計 ${nonBusinessDays}日（定休日${regularClosedDays}日・平日祝休日${nationalHolidayClosedDays}日・年末年始/独自休${companyClosedDays}日）`

  return {
    ok: true,
    startDateIso: formatIsoDate(startDate),
    endDateIso: formatIsoDate(endDate),
    effectiveEndDateIso: effectiveEndIso,
    includeEndDate,
    totalCalendarDays,
    businessDays,
    nonBusinessDays,
    regularClosedDays,
    nationalHolidayClosedDays,
    companyClosedDays,
    overlappingHolidayCount,
    hoursPerDay,
    totalWorkingHours,
    holidaysInPeriod,
    companyHolidaysInPeriod,
    usesEstimatedEquinox,
    invalidCustomEntries: customParsed.invalidEntries,
    summaryCopyText,
    scheduleRows,
  }
}

function addMonthsClamped(
  year: number,
  month: number,
  monthDelta: number,
  dayTarget: 'end' | number
): CalendarDate {
  const zeroBased = year * 12 + (month - 1) + monthDelta
  const nextYear = Math.floor(zeroBased / 12)
  const nextMonth = (((zeroBased % 12) + 12) % 12) + 1
  const maxDay = getDaysInMonth(nextYear, nextMonth)
  const day = dayTarget === 'end' ? maxDay : Math.min(dayTarget, maxDay)
  return { year: nextYear, month: nextMonth, day }
}

/**
 * モード3: 締め日・支払サイト期日計算（休日時の前営業日倒し／翌営業日送り対応）
 */
export function calculatePaymentDueDate(
  params: PaymentSiteParams
): PaymentSiteResult {
  const {
    transactionDateIso,
    closingDay,
    monthOffset,
    paymentDay,
    holidayShift,
    rules,
  } = params

  const ruleErr = validateRulesCommon(rules)
  if (ruleErr) return { ok: false, error: ruleErr }

  const txDate = parseIsoDate(transactionDateIso)
  if (!txDate) {
    return {
      ok: false,
      error: '取引日（基準日）に有効な日付（YYYY-MM-DD）を入力してください。',
    }
  }

  // 締め日の決定: 取引日の day が closingDay 以下なら当月締め、超えていれば翌月締め
  let closingDate: CalendarDate
  if (closingDay === 'end') {
    closingDate = addMonthsClamped(txDate.year, txDate.month, 0, 'end')
  } else if (txDate.day <= closingDay) {
    closingDate = addMonthsClamped(txDate.year, txDate.month, 0, closingDay)
  } else {
    closingDate = addMonthsClamped(txDate.year, txDate.month, 1, closingDay)
  }

  const rawDueDate = addMonthsClamped(
    closingDate.year,
    closingDate.month,
    monthOffset,
    paymentDay
  )

  if (
    rawDueDate.year < HOLIDAY_MIN_YEAR ||
    rawDueDate.year > HOLIDAY_MAX_YEAR
  ) {
    return {
      ok: false,
      error: `算出された支払期日（${rawDueDate.year}年）が祝日サポート範囲（${HOLIDAY_MIN_YEAR}〜${HOLIDAY_MAX_YEAR}年）外です。`,
    }
  }

  const customParsed = parseCustomHolidaysText(rules.customHolidaysText)
  const closedWeekdaySet = new Set(rules.closedWeekdays)

  let adjustedDate = rawDueDate
  let shiftedDays = 0
  const shiftReasons: string[] = []
  let usesEstimatedEquinox = rawDueDate.year > OFFICIAL_GAZETTE_CONFIRMED_YEAR

  try {
    if (holidayShift !== 'none') {
      const step = holidayShift === 'before' ? -1 : 1
      let probeEp = toEpochDays(rawDueDate)
      let guard = 0
      while (guard < 60) {
        const d = fromEpochDays(probeEp)
        if (d.year > OFFICIAL_GAZETTE_CONFIRMED_YEAR) {
          usesEstimatedEquinox = true
        }
        const ev = evaluateSingleDay(d, rules, customParsed.map, closedWeekdaySet)
        if (ev.isBusinessDay) {
          adjustedDate = d
          shiftedDays = probeEp - toEpochDays(rawDueDate)
          break
        }
        shiftReasons.push(`${ev.iso.slice(5)}(${ev.weekdayJa}): ${ev.reasons.join('・')}`)
        probeEp += step
        guard += 1
      }
    }

    // 12/31〜1/3 に着地していて年末年始プリセットが none の場合、銀行法施行令の注意を促す
    let bankYearEndNotice: string | null = null
    if (
      rules.yearEndPreset === 'none' &&
      ((adjustedDate.month === 12 && adjustedDate.day === 31) ||
        (adjustedDate.month === 1 && adjustedDate.day >= 1 && adjustedDate.day <= 3))
    ) {
      bankYearEndNotice =
        '12月31日〜1月3日は銀行法施行令第5条に基づく金融機関の休業日です。銀行振込・口座振替の期日を試算する場合は、上部の休業日プリセットで「銀行休業日（12/31〜1/3）」を選択してください。'
    }

    const closingIso = formatIsoDate(closingDate)
    const rawDueIso = formatIsoDate(rawDueDate)
    const adjustedDueIso = formatIsoDate(adjustedDate)
    const closingWareki = convertIsoToWareki(closingIso)
    const adjustedWareki = convertIsoToWareki(adjustedDueIso)

    const closingLabel = closingDay === 'end' ? '月末締め' : `${closingDay}日締め`
    const offsetLabel =
      monthOffset === 0
        ? '当月'
        : monthOffset === 1
          ? '翌月'
          : monthOffset === 2
            ? '翌々月'
            : `${monthOffset}ヶ月後`
    const payLabel = paymentDay === 'end' ? '末日払い' : `${paymentDay}日払い`
    const shiftLabel =
      holidayShift === 'before'
        ? '休日時は前営業日'
        : holidayShift === 'after'
          ? '休日時は翌営業日'
          : '休日調整なし'

    const quoteCopyText = `お支払期日：${formatJapaneseDate(adjustedDate)}［${adjustedWareki.warekiDateLabel}］（条件：${closingLabel}・${offsetLabel}${payLabel}／${shiftLabel}${shiftedDays !== 0 ? `・約定日 ${formatJapaneseDate(rawDueDate)} より調整` : ''}）`

    return {
      ok: true,
      transactionDateIso: formatIsoDate(txDate),
      closingDateIso: closingIso,
      closingDateFormatted: formatJapaneseDate(closingDate),
      closingWareki,
      rawDueDateIso: rawDueIso,
      rawDueDateFormatted: formatJapaneseDate(rawDueDate),
      adjustedDueDateIso: adjustedDueIso,
      adjustedDueDateFormatted: formatJapaneseDate(adjustedDate),
      adjustedWareki,
      shiftedDays,
      shiftReasons,
      bankYearEndNotice,
      usesEstimatedEquinox,
      invalidCustomEntries: customParsed.invalidEntries,
      quoteCopyText,
    }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : '支払期日のスライド先が祝日サポート範囲（2019〜2035年）を超えました。',
    }
  }
}

export interface MonthEndPaymentRow {
  year: number
  month: number
  monthEnd: string
  /** 月末が銀行休業日でなければ null */
  before: string | null
  after: string | null
}

/**
 * 「月末払い」の早見表。月末が銀行休業日（土日祝・12/31〜1/3）の月は、前後の営業日も返す。
 */
export function buildMonthEndPaymentRows(
  startYear: number,
  startMonth: number,
  count: number
): MonthEndPaymentRow[] {
  const rules: HolidayRuleConfig = { ...getDefaultHolidayRules(), yearEndPreset: 'bank' }
  return Array.from({ length: count }, (_, i) => {
    const { year, month } = addMonthsClamped(startYear, startMonth, i, 'end')
    const due = (holidayShift: HolidayShiftMode) => {
      const result = calculatePaymentDueDate({
        transactionDateIso: formatIsoDate({ year, month, day: 1 }),
        closingDay: 'end',
        monthOffset: 0,
        paymentDay: 'end',
        holidayShift,
        rules,
      })
      if (!result.ok || !result.rawDueDateFormatted || !result.adjustedDueDateFormatted) {
        throw new Error(result.error ?? `${year}年${month}月の月末を計算できません`)
      }
      return result
    }
    const before = due('before')
    const shifted = before.shiftedDays !== 0
    return {
      year,
      month,
      monthEnd: before.rawDueDateFormatted!,
      before: shifted ? before.adjustedDueDateFormatted! : null,
      after: shifted ? due('after').adjustedDueDateFormatted! : null,
    }
  })
}

/** ツールページ「実際に計算した結果」に載せる1件（ADR-007 §3-2）。 */
export interface BusinessDayTrialSide {
  label: string
  includeStartDay?: boolean
  rules: Partial<HolidayRuleConfig>
}

export interface BusinessDayTrial {
  id: string
  scene: string
  baseDateIso: string
  offsetDays: number
  /** ツールの設定（初期値に上書きする部分だけ） */
  tool: BusinessDayTrialSide
  /** 比べる数え方 */
  compare: BusinessDayTrialSide
  note: string
}

export interface BusinessDayTrialRow {
  id: string
  scene: string
  inputLabel: string
  toolLabel: string
  toolResult: string
  compareLabel: string
  compareResult: string
  /** 比べる数え方とのずれ（暦日。ツールの方が後なら正） */
  gapCalendarDays: number
  /** ツールの計算で飛ばした休日（例: 4/29 昭和の日） */
  skippedHolidays: string[]
  usesEstimatedEquinox: boolean
  note: string
}

const WEEKEND_ONLY: BusinessDayTrialSide = {
  label: '土日だけを除く（ExcelのWORKDAY関数に祝日を渡さないときと同じ）',
  rules: { includeNationalHolidays: false },
}
const DEFAULT_SIDE_LABEL = '土日・祝日を除く（このツールの初期設定）'

export const BUSINESS_DAY_FIXED_TRIALS: readonly BusinessDayTrial[] = [
  {
    id: 'gw-forward',
    scene: '連休前の受注：ゴールデンウィークをまたぐ納期',
    baseDateIso: '2027-04-28',
    offsetDays: 5,
    tool: { label: DEFAULT_SIDE_LABEL, rules: {} },
    compare: WEEKEND_ONLY,
    note: '祝日を除かないと、祝日の5月5日が納期になります。2027年は4月29日（木）と5月3日〜5日（月〜水）が祝日です。',
  },
  {
    id: 'gw-backward',
    scene: '納品日からの逆算：発注の締め切り',
    baseDateIso: '2027-05-10',
    offsetDays: -5,
    tool: { label: DEFAULT_SIDE_LABEL, rules: {} },
    compare: WEEKEND_ONLY,
    note: '祝日を除かないと、締め切りが祝日の5月3日になります。本当の締め切りは6日早い4月27日です。',
  },
  {
    id: 'silver-week',
    scene: '9月の連休：敬老の日と秋分の日',
    baseDateIso: '2027-09-17',
    offsetDays: 3,
    tool: { label: DEFAULT_SIDE_LABEL, rules: {} },
    compare: WEEKEND_ONLY,
    note: '2027年は9月20日（月）が敬老の日、9月23日（木）が秋分の日です。連休が2つに分かれるので見落としやすい週です。',
  },
  {
    id: 'year-end-bank',
    scene: '年末の振込：銀行の休業日を除く',
    baseDateIso: '2026-12-25',
    offsetDays: 5,
    tool: {
      label: '土日・祝日・銀行の年末年始（12/31〜1/3）を除く',
      rules: { yearEndPreset: 'bank' },
    },
    compare: WEEKEND_ONLY,
    note: '土日だけを除くと、元日の1月1日が答えになります。12月31日は祝日ではありませんが、銀行は休みです（銀行法施行令第5条）。',
  },
]

export const BUSINESS_DAY_LIMIT_TRIALS: readonly BusinessDayTrial[] = [
  {
    id: 'start-day',
    scene: '「受付から5営業日以内」：当日を数えるかどうか',
    baseDateIso: '2027-01-08',
    offsetDays: 5,
    tool: { label: '当日を数えない（初期設定・WORKDAY関数と同じ）', rules: {} },
    compare: { label: '当日を1日目に数える', includeStartDay: true, rules: {} },
    note: '同じ「5営業日」でも、数え方で1営業日（この例では暦で3日）変わります。どちらが正しいかは、契約や社内の決まりで決まります。',
  },
  {
    id: 'year-end-company',
    scene: '年末年始の休み：会社によって違う',
    baseDateIso: '2026-12-25',
    offsetDays: 5,
    tool: {
      label: '銀行の年末年始（12/31〜1/3）',
      rules: { yearEndPreset: 'bank' },
    },
    compare: {
      label: '一般企業の例（12/29〜1/4）',
      rules: { yearEndPreset: 'corporate' },
    },
    note: '祝日法で休みと決まっているのは1月1日だけです。相手の会社の休みが分からないと、答えは1つに決まりません。',
  },
  {
    id: 'obon',
    scene: 'お盆休み：会社の休業日は入れないと分からない',
    baseDateIso: '2027-08-10',
    offsetDays: 3,
    tool: { label: DEFAULT_SIDE_LABEL, rules: {} },
    compare: {
      label: '土日・祝日・お盆（8/13〜8/15）を除く',
      rules: { includeObon: true },
    },
    note: 'お盆は祝日ではありません。夏季休業や創立記念日などは、ツールの「独自休業日」に入れたときだけ除かれます。',
  },
  {
    id: 'equinox-2028',
    scene: '2028年の秋分の日：まだ確定していない祝日',
    baseDateIso: '2028-09-21',
    offsetDays: 1,
    tool: { label: DEFAULT_SIDE_LABEL, rules: {} },
    compare: WEEKEND_ONLY,
    note: '2028年の春分の日・秋分の日は、2027年2月の官報で確定します。それまでは国立天文台の計算による予定日で数えており、画面にもその旨を表示します。',
  },
]

function runBusinessDayTrialSide(trial: BusinessDayTrial, side: BusinessDayTrialSide) {
  const result = calculateBusinessDayOffset({
    baseDateIso: trial.baseDateIso,
    offsetDays: trial.offsetDays,
    includeStartDay: side.includeStartDay ?? false,
    rules: { ...getDefaultHolidayRules(), ...side.rules },
  })
  if (!result.ok || !result.targetDateIso || !result.targetDateFormatted) {
    throw new Error(result.error ?? `${trial.id} を計算できません`)
  }
  return result
}

const shortMonthDay = (iso: string) => {
  const d = parseIsoDate(iso)
  return d ? `${d.month}/${d.day}` : iso
}

export function buildBusinessDayTrialRows(
  trials: readonly BusinessDayTrial[]
): BusinessDayTrialRow[] {
  return trials.map((trial) => {
    const toolResult = runBusinessDayTrialSide(trial, trial.tool)
    const compareResult = runBusinessDayTrialSide(trial, trial.compare)
    const base = parseIsoDate(trial.baseDateIso)!
    const direction = trial.offsetDays >= 0 ? '後' : '前'
    const closedWeekdays = new Set(
      trial.tool.rules.closedWeekdays ?? getDefaultHolidayRules().closedWeekdays
    )
    // 土日に重なる休日は、休日が無くても飛ばす日なので載せない
    const skippedHolidays = [
      ...(toolResult.skippedNationalHolidays ?? []),
      ...(toolResult.skippedCompanyHolidays ?? []),
    ]
      .filter((h) => !closedWeekdays.has(getDayOfWeek(parseIsoDate(h.iso)!)))
      .sort((a, b) => a.iso.localeCompare(b.iso))
      .map((h) => `${shortMonthDay(h.iso)} ${h.name}`)
    return {
      id: trial.id,
      scene: trial.scene,
      inputLabel: `${formatJapaneseDate(base)}の${Math.abs(trial.offsetDays)}営業日${direction}`,
      toolLabel: trial.tool.label,
      toolResult: toolResult.targetDateFormatted!,
      compareLabel: trial.compare.label,
      compareResult: compareResult.targetDateFormatted!,
      gapCalendarDays:
        toEpochDays(parseIsoDate(toolResult.targetDateIso!)!) -
        toEpochDays(parseIsoDate(compareResult.targetDateIso!)!),
      skippedHolidays,
      usesEstimatedEquinox: Boolean(toolResult.usesEstimatedEquinox),
      note: trial.note,
    }
  })
}

/**
 * 月間ビジュアルカレンダー（日曜始まり・7列グリッド）用の純粋データを生成する。
 */
export function buildCalendarMonthGrid(params: {
  year: number
  month: number
  rules: HolidayRuleConfig
  baseDateIso?: string | null
  targetDateIso?: string | null
  rangeStartIso?: string | null
  rangeEndIso?: string | null
  stepNumberByIso?: Map<string, number>
}): CalendarMonthData | null {
  const {
    year,
    month,
    rules,
    baseDateIso = null,
    targetDateIso = null,
    rangeStartIso = null,
    rangeEndIso = null,
    stepNumberByIso,
  } = params

  if (
    year < HOLIDAY_MIN_YEAR ||
    year > HOLIDAY_MAX_YEAR ||
    month < 1 ||
    month > 12
  ) {
    return null
  }

  const customParsed = parseCustomHolidaysText(rules.customHolidaysText)
  const closedWeekdaySet = new Set(rules.closedWeekdays)

  const firstDay: CalendarDate = { year, month, day: 1 }
  const daysInMonth = getDaysInMonth(year, month)
  const lastDay: CalendarDate = { year, month, day: daysInMonth }

  const firstDow = getDayOfWeek(firstDay)
  const gridStartEp = toEpochDays(firstDay) - firstDow
  const lastDow = getDayOfWeek(lastDay)
  const gridEndEp = toEpochDays(lastDay) + (6 - lastDow)

  const weeks: CalendarCell[][] = []
  let currentWeek: CalendarCell[] = []
  const monthHolidays: CalendarMonthData['monthHolidays'] = []

  const minRangeIso =
    rangeStartIso && rangeEndIso
      ? rangeStartIso <= rangeEndIso
        ? rangeStartIso
        : rangeEndIso
      : null
  const maxRangeIso =
    rangeStartIso && rangeEndIso
      ? rangeStartIso <= rangeEndIso
        ? rangeEndIso
        : rangeStartIso
      : null

  for (let ep = gridStartEp; ep <= gridEndEp; ep++) {
    const d = fromEpochDays(ep)
    const iso = formatIsoDate(d)
    const inCurrentMonth = d.year === year && d.month === month

    let isBusinessDay = true
    let primaryKind: DayStatusKind = 'business'
    let holidayLabel: string | null = null

    if (d.year >= HOLIDAY_MIN_YEAR && d.year <= HOLIDAY_MAX_YEAR) {
      const ev = evaluateSingleDay(d, rules, customParsed.map, closedWeekdaySet)
      isBusinessDay = ev.isBusinessDay
      primaryKind = ev.primaryKind
      holidayLabel = ev.nationalHolidayName ?? ev.companyHolidayName

      if (inCurrentMonth && holidayLabel) {
        monthHolidays.push({
          iso,
          day: d.day,
          weekdayJa: ev.weekdayJa,
          label: holidayLabel,
          kind: ev.nationalHolidayName ? 'national-holiday' : 'company-closed',
        })
      }
    } else {
      const dow = getDayOfWeek(d)
      if (closedWeekdaySet.has(dow)) {
        isBusinessDay = false
        primaryKind = 'regular-closed'
      }
    }

    const isInHighlightRange = Boolean(
      minRangeIso && maxRangeIso && iso >= minRangeIso && iso <= maxRangeIso
    )

    currentWeek.push({
      iso,
      day: d.day,
      inCurrentMonth,
      weekdayIndex: getDayOfWeek(d),
      isBusinessDay,
      primaryKind,
      holidayLabel,
      isBaseDate: baseDateIso === iso,
      isTargetDate: targetDateIso === iso,
      isInHighlightRange,
      stepNumber: stepNumberByIso?.get(iso) ?? null,
    })

    if (currentWeek.length === 7) {
      weeks.push(currentWeek)
      currentWeek = []
    }
  }

  const midMonthWareki = convertIsoToWareki(formatIsoDate({ year, month, day: 15 }))
  const eraHeaderLabel = midMonthWareki.ok
    ? `${year}年（${midMonthWareki.eraName}${midMonthWareki.eraYearText}）${month}月`
    : `${year}年${month}月`

  return {
    year,
    month,
    eraHeaderLabel,
    weeks,
    monthHolidays,
  }
}

/**
 * Excel・スプレッドシート向けの数式インジェクション防御（セル先頭 =, +, -, @, TAB, CR）
 */
export function sanitizeSpreadsheetCell(value: string): string {
  const cleaned = String(value ?? '').replace(/\r?\n/g, ' ')
  if (/^[=+\-@\t\r]/.test(cleaned)) {
    return `'${cleaned}`
  }
  return cleaned
}

function escapeCsvField(value: string): string {
  const safe = sanitizeSpreadsheetCell(value)
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

/**
 * 日別スケジュール表を TSV（クリップボード貼付用）または UTF-8 CSV（BOMは呼び出し側で付与可）へ変換する。
 */
export function formatScheduleDelimited(
  rows: DayScheduleRow[],
  delimiter: '\t' | ','
): string {
  const header = [
    '日付(西暦)',
    '和暦',
    '曜日',
    '区分',
    '営業日カウント',
    '祝日・休業理由',
  ]
  const formatCell =
    delimiter === ','
      ? escapeCsvField
      : (v: string) => sanitizeSpreadsheetCell(v).replace(/\t/g, ' ')

  const lines = [header.map(formatCell).join(delimiter)]
  for (const row of rows) {
    const statusText = row.isBusinessDay ? '営業日' : '休業日'
    const stepText = row.stepNumber !== null && row.stepNumber > 0 ? `${row.stepNumber}営業日目` : ''
    const reasonText = row.reasons.join(' / ')
    lines.push(
      [
        row.iso,
        row.warekiFull,
        row.weekdayJa,
        statusText,
        stepText,
        reasonText,
      ]
        .map(formatCell)
        .join(delimiter)
    )
  }
  return lines.join('\r\n')
}
