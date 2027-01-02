import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  BUSINESS_DAY_FIXED_TRIALS,
  BUSINESS_DAY_LIMIT_TRIALS,
  HOLIDAY_MAX_YEAR,
  HOLIDAY_MIN_YEAR,
  buildBusinessDayTrialRows,
  buildCalendarMonthGrid,
  calculateBusinessDayOffset,
  buildMonthEndPaymentRows,
  calculatePaymentDueDate,
  convertIsoToWareki,
  convertWarekiToIso,
  countBusinessDaysInRange,
  formatIsoDate,
  formatScheduleDelimited,
  fromEpochDays,
  getDefaultHolidayRules,
  getInitialDates,
  getJapaneseHolidaysForYear,
  getJstTodayIso,
  parseCustomHolidaysText,
  parseIsoDate,
  sanitizeSpreadsheetCell,
  toEpochDays,
} from '../jp-business-days'

describe('jp-business-days: calendar arithmetic & validation', () => {
  it('rejects non-existent calendar dates without silent rollover', () => {
    expect(parseIsoDate('2026-02-29')).toBeNull() // 2026 is not leap year
    expect(parseIsoDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 })
    expect(parseIsoDate('2100-02-29')).toBeNull() // 100-year non-leap rule
    expect(parseIsoDate('2000-02-29')).toEqual({ year: 2000, month: 2, day: 29 })
    expect(parseIsoDate('2026-04-31')).toBeNull()
    expect(parseIsoDate('2026-13-01')).toBeNull()
    expect(parseIsoDate('2026/12/01')).toBeNull()
  })

  it('computes JST calendar date deterministically regardless of host timezone', () => {
    // 2026-11-30 00:30:00 JST = 2026-11-29 15:30:00 UTC
    const utcMs = Date.UTC(2026, 10, 29, 15, 30, 0)
    expect(getJstTodayIso(utcMs)).toBe('2026-11-30')

    // 2026-11-29 23:59:59 JST = 2026-11-29 14:59:59 UTC
    const beforeMidnightJst = Date.UTC(2026, 10, 29, 14, 59, 59)
    expect(getJstTodayIso(beforeMidnightJst)).toBe('2026-11-29')
  })
})

describe('jp-business-days: 画面を開いたときの日付（L-46）', () => {
  it('今日と、その月の初日・末日を返す', () => {
    expect(getInitialDates('2027-01-01')).toEqual({
      today: '2027-01-01',
      monthStart: '2027-01-01',
      monthEnd: '2027-01-31',
      reiwa: { year: '9', month: '1', day: '1' },
    })
    expect(getInitialDates('2028-02-10').monthEnd).toBe('2028-02-29')
  })
})

describe('jp-business-days: Japanese national holiday law edge cases', () => {
  it('accurately derives 2026 Golden Week multi-holiday substitute (5/6) and Silver Week citizens holiday (9/22)', () => {
    const h2026 = getJapaneseHolidaysForYear(2026)

    // 2026-05-03 (Sun: Constitution Day) jumps over 5/4 and 5/5 to make 5/6 (Wed) a substitute holiday
    expect(h2026.get('2026-05-03')?.name).toBe('憲法記念日')
    expect(h2026.get('2026-05-06')?.kind).toBe('substitute')
    expect(h2026.get('2026-05-06')?.name).toContain('振替休日')

    // 2026-09-21 (Mon: Respect for the Aged Day) and 2026-09-23 (Wed: Autumnal Equinox) sandwich 2026-09-22 (Tue)
    expect(h2026.get('2026-09-21')?.name).toBe('敬老の日')
    expect(h2026.get('2026-09-22')?.name).toBe('国民の休日')
    expect(h2026.get('2026-09-22')?.kind).toBe('citizens')
    expect(h2026.get('2026-09-23')?.name).toBe('秋分の日')
    expect(h2026.get('2026-09-23')?.isEstimatedEquinox).toBe(false)
  })

  it('accurately derives 2027 vernal equinox substitute (3/22) and 2028/2032 estimated equinoxes', () => {
    const h2027 = getJapaneseHolidaysForYear(2027)
    expect(h2027.get('2027-03-21')?.name).toBe('春分の日')
    expect(h2027.get('2027-03-22')?.kind).toBe('substitute')
    expect(h2027.get('2027-03-21')?.isEstimatedEquinox).toBe(false)

    // 2028 autumnal equinox is Sep 22 (estimated)
    const h2028 = getJapaneseHolidaysForYear(2028)
    expect(h2028.get('2028-09-22')?.name).toBe('秋分の日')
    expect(h2028.get('2028-09-22')?.isEstimatedEquinox).toBe(true)

    // 2032 Silver Week: 9/20 (Mon) + 9/21 (Tue: Citizens' Holiday) + 9/22 (Wed: Autumnal Equinox)
    const h2032 = getJapaneseHolidaysForYear(2032)
    expect(h2032.get('2032-09-20')?.name).toBe('敬老の日')
    expect(h2032.get('2032-09-21')?.name).toBe('国民の休日')
    expect(h2032.get('2032-09-22')?.name).toBe('秋分の日')
  })

  it('supports 2019 Imperial 10-day holiday and 2020/2021 Olympic holiday shifts', () => {
    const h2019 = getJapaneseHolidaysForYear(2019)
    expect(h2019.has('2019-02-23')).toBe(false) // No Emperor's Birthday in 2019
    expect(h2019.get('2019-04-30')?.name).toBe('国民の休日')
    expect(h2019.get('2019-05-01')?.name).toBe('天皇の即位の日')
    expect(h2019.get('2019-05-02')?.name).toBe('国民の休日')
    expect(h2019.get('2019-05-06')?.kind).toBe('substitute')
    expect(h2019.get('2019-10-22')?.name).toBe('即位礼正殿の儀')

    const h2020 = getJapaneseHolidaysForYear(2020)
    expect(h2020.get('2020-07-23')?.name).toBe('海の日')
    expect(h2020.get('2020-07-24')?.name).toBe('スポーツの日')
    expect(h2020.get('2020-08-10')?.name).toBe('山の日')

    const h2021 = getJapaneseHolidaysForYear(2021)
    expect(h2021.get('2021-07-22')?.name).toBe('海の日')
    expect(h2021.get('2021-07-23')?.name).toBe('スポーツの日')
    expect(h2021.get('2021-08-08')?.name).toBe('山の日')
    expect(h2021.get('2021-08-09')?.kind).toBe('substitute')
  })

  it('throws RangeError outside supported holiday years (2019-2035) to prevent silent wrong answers', () => {
    expect(() => getJapaneseHolidaysForYear(2018)).toThrow(RangeError)
    expect(() => getJapaneseHolidaysForYear(2036)).toThrow(RangeError)
  })
})

describe('jp-business-days: Wareki & fiscal year conversion', () => {
  it('enforces exact day-level era transitions (Showa/Heisei and Heisei/Reiwa)', () => {
    const s64 = convertIsoToWareki('1989-01-07')
    expect(s64.warekiDateLabel).toBe('昭和64年1月7日')
    expect(s64.fiscalYearLabel).toBe('1988年度（昭和63年度）')

    const h1 = convertIsoToWareki('1989-01-08')
    expect(h1.warekiDateLabel).toBe('平成元年1月8日')
    expect(h1.warekiShort).toBe('H1.1.8')

    const h31 = convertIsoToWareki('2019-04-30')
    expect(h31.warekiDateLabel).toBe('平成31年4月30日')
    expect(h31.fiscalYearLabel).toBe('2019年度（平成31年度／令和元年度）')

    const r1 = convertIsoToWareki('2019-05-01')
    expect(r1.warekiDateLabel).toBe('令和元年5月1日')
    expect(r1.warekiShort).toBe('R1.5.1')

    const r9Jan = convertIsoToWareki('2027-01-15')
    expect(r9Jan.warekiDateLabel).toBe('令和9年1月15日')
    expect(r9Jan.fiscalYear).toBe(2026)
    expect(r9Jan.fiscalYearLabel).toBe('2026年度（令和8年度）')
  })

  it('resolves reverse Wareki input including 元年, post-era contractual years, and rejects invalid dates', () => {
    const r1 = convertWarekiToIso('reiwa', '元', 5, 1)
    expect(r1.ok).toBe(true)
    expect(r1.iso).toBe('2019-05-01')
    expect(r1.eraBoundaryNote).toBeNull()

    // Contractual extended era notation: Heisei 35 -> 2023 (Reiwa 5) with boundary note
    const h35 = convertWarekiToIso('heisei', 35, 6, 1)
    expect(h35.ok).toBe(true)
    expect(h35.iso).toBe('2023-06-01')
    expect(h35.warekiDateLabel).toBe('令和5年6月1日')
    expect(h35.eraBoundaryNote).toContain('令和5年6月1日')

    // Non-leap Feb 29 in Reiwa 8 (2026) must fail
    const badLeap = convertWarekiToIso('reiwa', 8, 2, 29)
    expect(badLeap.ok).toBe(false)
    expect(badLeap.error).toContain('存在しません')
  })
})

describe('jp-business-days: offset, range count, and payment due date', () => {
  it('calculates Silver Week +5 business days (both start excluded and start included)', () => {
    const rules = getDefaultHolidayRules()

    // 2026-09-18 (Fri) + 5 business days (start excluded):
    // Skips 9/19(Sat), 9/20(Sun), 9/21(Mon), 9/22(Tue), 9/23(Wed)
    // Counts 9/24(Thu:1), 9/25(Fri:2), skips 9/26-27, counts 9/28(Mon:3), 9/29(Tue:4), 9/30(Wed:5)
    const resExcl = calculateBusinessDayOffset({
      baseDateIso: '2026-09-18',
      offsetDays: 5,
      includeStartDay: false,
      rules,
    })
    expect(resExcl.ok).toBe(true)
    expect(resExcl.targetDateIso).toBe('2026-09-30')
    expect(resExcl.skippedTotalDays).toBe(7)
    expect(resExcl.skippedNationalHolidays?.map((h) => h.name)).toEqual([
      '敬老の日',
      '国民の休日',
      '秋分の日',
    ])

    // Same with includeStartDay = true: 9/18(Fri) is day 1 -> target is 9/29(Tue)
    const resIncl = calculateBusinessDayOffset({
      baseDateIso: '2026-09-18',
      offsetDays: 5,
      includeStartDay: true,
      rules,
    })
    expect(resIncl.ok).toBe(true)
    expect(resIncl.targetDateIso).toBe('2026-09-29')

    // When baseDate itself is Saturday (9/19) and includeStartDay = true, day 1 shifts to 9/24(Thu) with note
    const resHolidayStart = calculateBusinessDayOffset({
      baseDateIso: '2026-09-19',
      offsetDays: 1,
      includeStartDay: true,
      rules,
    })
    expect(resHolidayStart.ok).toBe(true)
    expect(resHolidayStart.targetDateIso).toBe('2026-09-24')
    expect(resHolidayStart.startDayAdjustedNote).toContain('2026年9月24日（木）')
  })

  it('supports reverse deadline calculation (-N business days) across year-end presets', () => {
    const corpRules = {
      ...getDefaultHolidayRules(),
      yearEndPreset: 'corporate' as const, // 12/29 - 1/4 closed
    }

    // Delivery on 2027-01-06 (Wed), 3 business days prior (excluding 1/6):
    // 1/5 (Tue) = -1, skips 1/4..12/29 and weekend 12/26-27 -> 12/28 (Mon) = -2, 12/25 (Fri) = -3
    const rev = calculateBusinessDayOffset({
      baseDateIso: '2027-01-06',
      offsetDays: -3,
      includeStartDay: false,
      rules: corpRules,
    })
    expect(rev.ok).toBe(true)
    expect(rev.targetDateIso).toBe('2026-12-25')
  })

  it('prevents infinite loops when all 7 weekdays are marked closed', () => {
    const allClosedRules = {
      ...getDefaultHolidayRules(),
      closedWeekdays: [0, 1, 2, 3, 4, 5, 6],
    }
    const res = calculateBusinessDayOffset({
      baseDateIso: '2026-12-01',
      offsetDays: 3,
      includeStartDay: false,
      rules: allClosedRules,
    })
    expect(res.ok).toBe(false)
    expect(res.error).toContain('すべての曜日')
  })

  it('handles payment site month-end clamping and bank year-end holiday shifts (12/31)', () => {
    const bankRules = {
      ...getDefaultHolidayRules(),
      yearEndPreset: 'bank' as const, // 12/31 - 1/3 closed
    }

    // Nov 2026 month-end close, next month-end pay -> raw 2026-12-31 (Thu, Bank Holiday)
    // Shift before -> 2026-12-30 (Wed)
    const payBefore = calculatePaymentDueDate({
      transactionDateIso: '2026-11-20',
      closingDay: 'end',
      monthOffset: 1,
      paymentDay: 'end',
      holidayShift: 'before',
      rules: bankRules,
    })
    expect(payBefore.ok).toBe(true)
    expect(payBefore.closingDateIso).toBe('2026-11-30')
    expect(payBefore.rawDueDateIso).toBe('2026-12-31')
    expect(payBefore.adjustedDueDateIso).toBe('2026-12-30')

    // Shift after -> skips 12/31(Thu), 1/1(Fri), 1/2(Sat), 1/3(Sun) -> 2027-01-04 (Mon)
    const payAfter = calculatePaymentDueDate({
      transactionDateIso: '2026-11-20',
      closingDay: 'end',
      monthOffset: 1,
      paymentDay: 'end',
      holidayShift: 'after',
      rules: bankRules,
    })
    expect(payAfter.ok).toBe(true)
    expect(payAfter.adjustedDueDateIso).toBe('2027-01-04')

    // Warns if yearEndPreset is 'none' when landing on Dec 31
    const payWarn = calculatePaymentDueDate({
      transactionDateIso: '2026-11-20',
      closingDay: 'end',
      monthOffset: 1,
      paymentDay: 'end',
      holidayShift: 'before',
      rules: getDefaultHolidayRules(),
    })
    expect(payWarn.adjustedDueDateIso).toBe('2026-12-31')
    expect(payWarn.bankYearEndNotice).toContain('銀行法施行令第5条')
  })

  it('parses custom holidays, builds calendar grids, and guards CSV formula injection', () => {
    const parsed = parseCustomHolidaysText(
      '2026-12-28 冬季一斉有給\n2026-08-10..2026-08-12 夏季休暇\ninvalid-date'
    )
    expect(parsed.map.get('2026-12-28')).toBe('冬季一斉有給')
    expect(parsed.map.get('2026-08-11')).toBe('夏季休暇')
    expect(parsed.invalidEntries).toEqual(['invalid-date'])

    expect(sanitizeSpreadsheetCell('=CMD()')).toBe("'=CMD()")
    expect(sanitizeSpreadsheetCell('+100')).toBe("'+100")

    const rangeRes = countBusinessDaysInRange({
      startDateIso: '2026-12-25',
      endDateIso: '2026-12-29',
      includeEndDate: true,
      hoursPerDay: 7.5,
      rules: {
        ...getDefaultHolidayRules(),
        customHolidaysText: '2026-12-28 =HYPERLINK("https://evil.invalid")',
      },
    })
    expect(rangeRes.ok).toBe(true)
    const csv = formatScheduleDelimited(rangeRes.scheduleRows!, ',')
    expect(csv).toContain("'=HYPERLINK")

    const grid = buildCalendarMonthGrid({
      year: 2026,
      month: 9,
      rules: getDefaultHolidayRules(),
      baseDateIso: '2026-09-18',
      targetDateIso: '2026-09-30',
    })
    expect(grid).not.toBeNull()
    expect(grid!.monthHolidays.map((h) => h.label)).toEqual([
      '敬老の日',
      '国民の休日',
      '秋分の日',
    ])
  })
})

describe('jp-business-days: property-based invariants (fast-check)', () => {
  const minEp = toEpochDays({ year: HOLIDAY_MIN_YEAR + 1, month: 1, day: 1 })
  const maxEp = toEpochDays({ year: HOLIDAY_MAX_YEAR - 1, month: 12, day: 31 })

  it('partition invariant: business + regularClosed + nationalHolidayClosed + companyClosed === totalCalendarDays', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: minEp, max: maxEp - 120 }),
        fc.integer({ min: 0, max: 120 }),
        fc.constantFrom('none', 'bank', 'government', 'corporate'),
        fc.boolean(),
        (startEp, span, yearEndPreset, includeObon) => {
          const startIso = formatIsoDate(fromEpochDays(startEp))
          const endIso = formatIsoDate(fromEpochDays(startEp + span))
          const res = countBusinessDaysInRange({
            startDateIso: startIso,
            endDateIso: endIso,
            includeEndDate: true,
            hoursPerDay: 8,
            rules: {
              ...getDefaultHolidayRules(),
              yearEndPreset,
              includeObon,
            },
          })

          expect(res.ok).toBe(true)
          expect(res.totalCalendarDays).toBe(span + 1)
          expect(
            res.businessDays! +
              res.regularClosedDays! +
              res.nationalHolidayClosedDays! +
              res.companyClosedDays!
          ).toBe(res.totalCalendarDays)
        }
      ),
      { numRuns: 100 }
    )
  })

  it('offset consistency: counting business days strictly after baseDate up to +N target equals N', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: minEp, max: maxEp - 90 }),
        fc.integer({ min: 1, max: 30 }),
        (baseEp, n) => {
          const rules = getDefaultHolidayRules()
          const baseIso = formatIsoDate(fromEpochDays(baseEp))
          const offsetRes = calculateBusinessDayOffset({
            baseDateIso: baseIso,
            offsetDays: n,
            includeStartDay: false,
            rules,
          })
          expect(offsetRes.ok).toBe(true)

          const nextDayIso = formatIsoDate(fromEpochDays(baseEp + 1))
          const rangeRes = countBusinessDaysInRange({
            startDateIso: nextDayIso,
            endDateIso: offsetRes.targetDateIso!,
            includeEndDate: true,
            hoursPerDay: 8,
            rules,
          })
          expect(rangeRes.ok).toBe(true)
          expect(rangeRes.businessDays).toBe(n)
        }
      ),
      { numRuns: 100 }
    )
  })
})

describe('jp-business-days: month-end payment table', () => {
  it('shows bank business days around month ends that fall on a bank holiday', () => {
    const rows = buildMonthEndPaymentRows(2026, 12, 13)
    expect(rows).toHaveLength(13)
    const pick = (year: number, month: number) =>
      rows.find((r) => r.year === year && r.month === month)
    // 12/31（木）は銀行休業日。翌年の 1/1〜1/3 も飛ばす
    expect(pick(2026, 12)).toMatchObject({
      before: '2026年12月30日（水）',
      after: '2027年1月4日（月）',
    })
    expect(pick(2027, 1)).toEqual({
      year: 2027,
      month: 1,
      monthEnd: '2027年1月31日（日）',
      before: '2027年1月29日（金）',
      after: '2027年2月1日（月）',
    })
    expect(pick(2027, 2)).toMatchObject({
      monthEnd: '2027年2月28日（日）',
      before: '2027年2月26日（金）',
      after: '2027年3月1日（月）',
    })
    // 3/31（水）は営業日なので調整しない
    expect(pick(2027, 3)).toMatchObject({ before: null, after: null })
    expect(rows.at(-1)).toMatchObject({ year: 2027, month: 12 })
  })
})

// ツールページ「実際に計算した結果」と同じ値。計算処理を変えて失敗したら、ページの説明も見直すこと（ADR-007 §3-2）。
describe('jp-business-days trial table on the tool page', () => {
  const pick = (trials: Parameters<typeof buildBusinessDayTrialRows>[0]) =>
    buildBusinessDayTrialRows(trials).map((r) => [
      r.id,
      r.toolResult,
      r.compareResult,
      r.gapCalendarDays,
      r.skippedHolidays,
      r.usesEstimatedEquinox,
    ])

  it('shows how far a weekend-only count (WORKDAY without holidays) drifts', () => {
    expect(pick(BUSINESS_DAY_FIXED_TRIALS)).toEqual([
      ['gw-forward', '2027年5月11日（火）', '2027年5月5日（水）', 6, ['4/29 昭和の日', '5/3 憲法記念日', '5/4 みどりの日', '5/5 こどもの日'], false],
      ['gw-backward', '2027年4月27日（火）', '2027年5月3日（月）', -6, ['4/29 昭和の日', '5/3 憲法記念日', '5/4 みどりの日', '5/5 こどもの日'], false],
      ['silver-week', '2027年9月24日（金）', '2027年9月22日（水）', 2, ['9/20 敬老の日', '9/23 秋分の日'], false],
      ['year-end-bank', '2027年1月5日（火）', '2027年1月1日（金）', 4, ['12/31 銀行休業日（年末年始）', '1/1 元日'], false],
    ])
  })

  it('documents the answers that depend on contracts, company holidays and unconfirmed equinoxes', () => {
    expect(pick(BUSINESS_DAY_LIMIT_TRIALS)).toEqual([
      ['start-day', '2027年1月18日（月）', '2027年1月15日（金）', 3, ['1/11 成人の日'], false],
      ['year-end-company', '2027年1月5日（火）', '2027年1月8日（金）', -3, ['12/31 銀行休業日（年末年始）', '1/1 元日'], false],
      ['obon', '2027年8月16日（月）', '2027年8月17日（火）', -1, ['8/11 山の日'], false],
      ['equinox-2028', '2028年9月25日（月）', '2028年9月22日（金）', 3, ['9/22 秋分の日'], true],
    ])
  })

  it('labels the input with the direction of the count', () => {
    const rows = buildBusinessDayTrialRows(BUSINESS_DAY_FIXED_TRIALS)
    expect(rows[0].inputLabel).toBe('2027年4月28日（水）の5営業日後')
    expect(rows[1].inputLabel).toBe('2027年5月10日（月）の5営業日前')
  })
})
