import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  SAMPLE_DIRTY_TEXT,
  TEXT_CLEANER_FIXED_TRIALS,
  TEXT_CLEANER_LIMIT_TRIALS,
  buildTextCleanerTrialRows,
  cleanText,
  classifyCp932Char,
  computeTextMetrics,
  countInvisibleIssues,
  getPresetOptions,
  inspectTextIssues,
} from '../text-cleaner'

describe('text-cleaner pure logic', () => {
  it('detects and removes Trojan Source Bidi overrides, Unicode Tags, ZWSP, BOM, SHY, and NBSP', () => {
    const input =
      '\uFEFFhello\u200Bworld\u202Etxt.exe\u00ADline\u00A0space\u{E0061}\u{E0062}'
    const res = cleanText(input, getPresetOptions('standard'))

    expect(res.cleanedText).toBe('helloworldtxt.exeline space')
    expect(res.beforeIssueCounts.bidiControl).toBe(1)
    expect(res.beforeIssueCounts.promptTag).toBe(2)
    expect(res.beforeIssueCounts.zeroWidth).toBe(3)
    expect(res.beforeIssueCounts.exoticSpace).toBe(1)
    expect(res.afterIssueCounts.bidiControl).toBe(0)
    expect(res.afterIssueCounts.promptTag).toBe(0)
    expect(res.afterIssueCounts.zeroWidth).toBe(0)
    expect(res.afterIssueCounts.exoticSpace).toBe(0)
  })

  it('検査のみでは、残った見えない文字を0件と数えない (#173)', () => {
    const input = 'a\u200Bb\u00A0c\u202Ed\u0001'
    const inspected = cleanText(input, getPresetOptions('inspect-only'))
    expect(inspected.cleanedText).toBe(input)
    expect(countInvisibleIssues(inspected.afterIssueCounts)).toEqual({ dangerous: 1, hidden: 3 })
    const cleaned = cleanText(input, getPresetOptions('standard'))
    expect(countInvisibleIssues(cleaned.afterIssueCounts)).toEqual({ dangerous: 0, hidden: 0 })
  })

  it('repairs Kangxi radicals and CJK radical supplements into standard kanji', () => {
    // ⼤(\u2F24) ⼭(\u2F2D) ⽥(\u2F65) ⺅(\u2E85)
    const input = '\u2F24\u962A \u2F2D\u2F65\u592A\u90CE \u2E85'
    const res = cleanText(input, getPresetOptions('standard'))

    expect(res.cleanedText).toBe('\u5927\u962A \u5C71\u7530\u592A\u90CE \u4EBA')
    expect(res.beforeIssueCounts.kangxiRadical).toBe(3)
    expect(res.beforeIssueCounts.cjkRadical).toBe(1)
    expect(res.afterIssueCounts.kangxiRadical).toBe(0)
    expect(res.afterIssueCounts.cjkRadical).toBe(0)
  })

  it('prevents NFKC corruption traps (exponents, adjacent circled numbers, fullwidth punctuation/space, kana long vowel, fractions)', () => {
    const input =
      '10\u00B2m\u00B3 \u7B2C1\u6761\u2460 \u2776\u9805 \uFF08\u30B5\u30FC\u30D0\u30FC\uFF09\u30000120\u2212345\u2012678 \u00BC'
    const res = cleanText(input, getPresetOptions('form-csv'))

    expect(res.cleanedText).toBe(
      '10\u00B2m\u00B3 \u7B2C1\u6761(1) (1)\u9805 \uFF08\u30B5\u30FC\u30D0\u30FC\uFF09\u30000120-345-678 1/4'
    )
    expect(res.cleanedText).not.toContain('102')
    expect(res.cleanedText).not.toContain('\u7B2C1\u67611')
    expect(res.cleanedText).not.toContain('\u2044')
  })

  it('unifies numeric phone long-vowel typo while preserving katakana long vowel', () => {
    const input = '\u30B5\u30FC\u30D0\u30FC\u306E\u96FB\u8A710120\u30FC345\u30FC678'
    const res = cleanText(input, getPresetOptions('form-csv'))

    expect(res.cleanedText).toBe('\u30B5\u30FC\u30D0\u30FC\u306E\u96FB\u8A710120-345-678')
  })

  it('protects person variant kanji and CJK IVS by default, and converts only when convertVariantKanji is enabled', () => {
    const input = '\u9AD9\u6A4B \u5C71\uFA11 \u{20BB7}\u91CE \u845B\u{E0100}\u5E02'

    const protectedRes = cleanText(input, getPresetOptions('form-csv'))
    expect(protectedRes.cleanedText).toBe(input)
    expect(protectedRes.beforeIssueCounts.variantKanji).toBe(4)

    const convertedRes = cleanText(
      input,
      getPresetOptions('form-csv', { convertVariantKanji: true })
    )
    expect(convertedRes.cleanedText).toBe('\u9AD8\u6A4B \u5C71\u5D0E \u5409\u91CE \u845B\u5E02')
    expect(convertedRes.afterIssueCounts.variantKanji).toBe(0)
    expect(convertedRes.afterMetrics.sjisUnencodableCount).toBe(0)
  })

  it('distinguishes legitimate emoji ZWJ/VS16 from suspicious variation selectors', () => {
    const familyEmoji = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'
    const suspicious = `A\uFE00B\u200DC${familyEmoji}`
    const res = cleanText(suspicious, getPresetOptions('standard'))

    expect(res.cleanedText).toBe(`ABC${familyEmoji}`)
    expect(res.beforeIssueCounts.promptTag).toBe(1)
    expect(res.beforeIssueCounts.zeroWidth).toBe(1)
  })

  it('merges Mac NFD dakuten/handakuten safely without corrupting compatibility kanji', () => {
    const input = '\u304B\u3099\u306F\u309A \u5C71\uFA11'
    const res = cleanText(input, getPresetOptions('standard'))

    expect(res.cleanedText).toBe('\u304C\u3071 \u5C71\uFA11')
    expect(res.summary.mergedNfdCount).toBe(2)
  })

  it('converts halfwidth katakana with voiced marks to fullwidth in form-csv preset', () => {
    const input = '\uFF76\uFF9E\uFF77\uFF9E\uFF78\uFF9E\uFF8A\uFF9F\uFF73\uFF9E \uFF66\uFF9E \uFF62\uFF83\uFF7D\uFF84\uFF63'
    const res = cleanText(input, getPresetOptions('form-csv'))

    expect(res.cleanedText).toBe('\u30AC\u30AE\u30B0\u30D1\u30F4 \u30FA \u300C\u30C6\u30B9\u30C8\u300D')
  })

  it('expands platform-dependent corporate, era, unit, roman, double-circled, and escaped symbols in form-csv preset', () => {
    const input =
      '\u3231\u32FF6\u5E74 \u337F\u30C6\u30B9\u30C8 \u24F5\u9805 \u2162\u7AE0 150\u339C \u33A1 \u2121 \u21161 \u3299 \u260E'
    const res = cleanText(input, getPresetOptions('form-csv'))

    expect(res.cleanedText).toBe(
      '(\u682A)\u4EE4\u548C6\u5E74 \u682A\u5F0F\u4F1A\u793E\u30C6\u30B9\u30C8 (1)\u9805 III\u7AE0 150mm m2 TEL No.1 (\u79D8) TEL'
    )
    expect(res.afterIssueCounts.cp932Ext).toBe(0)
    expect(res.afterMetrics.sjisUnencodableCount).toBe(0)
  })

  it('classifies CP932 extensions, mapping drifts, and unencodable chars accurately', () => {
    expect(classifyCp932Char('\u2460')).toBe('cp932-ext') // ① 0x8740
    expect(classifyCp932Char('\u9AD9')).toBe('cp932-ext') // 髙 0xEEE0
    expect(classifyCp932Char('\u301C')).toBe('mapping-drift') // 〜
    expect(classifyCp932Char('\u2212')).toBe('mapping-drift') // −
    expect(classifyCp932Char('\u{20BB7}')).toBe('unencodable') // 𠮷
    expect(classifyCp932Char('\u32FF')).toBe('unencodable') // ㋿
    expect(classifyCp932Char('\u6F22')).toBe('jis-standard') // 漢
  })

  it('computes grapheme, code point, UTF-16, UTF-8, SJIS bytes, and CRLF vs LF differences accurately', () => {
    const familyEmoji = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'
    const emojiMetrics = computeTextMetrics(familyEmoji, 'lf')
    expect(emojiMetrics.graphemes).toBe(1)
    expect(emojiMetrics.codePoints).toBe(5)
    expect(emojiMetrics.utf16Units).toBe(8)
    expect(emojiMetrics.sjisUnencodableCount).toBe(5)

    const ivsText = '\u845B\u{E0100}'
    const ivsMetrics = computeTextMetrics(ivsText, 'lf')
    expect(ivsMetrics.graphemes).toBe(1)
    expect(ivsMetrics.codePoints).toBe(2)
    expect(ivsMetrics.utf16Units).toBe(3)

    const lf = computeTextMetrics('A\nB', 'lf')
    const crlf = computeTextMetrics('A\nB', 'crlf')
    expect(lf.utf8Bytes).toBe(3)
    expect(crlf.utf8Bytes).toBe(4)
    expect(lf.sjisBytes).toBe(3)
    expect(crlf.sjisBytes).toBe(4)
  })

  it('handles ai-code preset (smart quotes, NBSP, LF, LS/PS, trim trailing spaces)', () => {
    const input = 'const s = \u201Chello\u201D\u00A0  \r\nconst t = \u2018a\u2019\u2028return s'
    const res = cleanText(input, getPresetOptions('ai-code'))

    expect(res.cleanedText).toBe('const s = "hello"\nconst t = \'a\'\nreturn s')
  })

  it('keeps input unmodified in inspect-only preset while still reporting issues', () => {
    const res = cleanText(SAMPLE_DIRTY_TEXT, getPresetOptions('inspect-only'))

    expect(res.cleanedText).toBe(SAMPLE_DIRTY_TEXT)
    expect(res.summary.totalReplacements).toBe(0)
    expect(res.beforeIssueCounts.kangxiRadical).toBe(3)
    expect(res.beforeIssueCounts.zeroWidth).toBe(1)
    expect(res.xraySegments.some((s) => s.kind === 'issue')).toBe(true)
  })

  it('processes SAMPLE_DIRTY_TEXT cleanly across presets with visible changes and changeItems (L-20)', () => {
    const stdRes = cleanText(SAMPLE_DIRTY_TEXT, getPresetOptions('standard'))
    expect(stdRes.cleanedText).toContain('\u5927\u962A\u652F\u793E\u306E\u9AD9\u6A4B\u69D8')
    expect(stdRes.cleanedText).toContain('\u5C71\u7530\u592A\u90CE\u69D8')
    expect(stdRes.cleanedText).toContain('\u304C\u3063\u3061\u308A')
    expect(stdRes.cleanedText).toContain('\u3231')
    expect(stdRes.changeItems.length).toBeGreaterThan(0)

    const formRes = cleanText(SAMPLE_DIRTY_TEXT, getPresetOptions('form-csv'))
    expect(formRes.cleanedText).not.toBe(SAMPLE_DIRTY_TEXT)
    expect(formRes.cleanedText).toContain('(\u682A)\u30B5\u30F3\u30D7\u30EB\u5546\u4E8B')
    expect(formRes.cleanedText).toContain('\u682A\u5F0F\u4F1A\u793E\u30C6\u30B9\u30C8\u4F01\u753B')
    expect(formRes.cleanedText).toContain('\u4EE4\u548C6\u5E74\u5EA6')
    expect(formRes.cleanedText).toContain('\u7B2C(1)\u56DB\u534A\u671F')
    expect(formRes.cleanedText).toContain('0120-345-678')
    expect(formRes.cleanedText).toContain('PDF\u304B\u3089')
    expect(formRes.cleanedText).toContain('150mm')
    expect(formRes.cleanedText).toContain('\u9AD9\u6A4B\u69D8')
    expect(formRes.changeItems.length).toBeGreaterThanOrEqual(5)
  })

  it('repairs CJK radical supplements into modern JIS Joyo kanji without old-form corruption, and leaves standard Windows wave dash intact (L-20)', () => {
    // ⻘(\u2ED8)->青 ⻨(\u2EE8)->麦 ⻫(\u2EEB)->斉 ⻬(\u2EEC)->歯 ⻭(\u2EED)->竜 ⻮(\u2EEE)->亀
    const radicals = '\u2ED8\u2EE8\u2EEB\u2EEC\u2EED\u2EEE'
    const res = cleanText(radicals, getPresetOptions('standard'))
    expect(res.cleanedText).toBe('\u9752\u9EA6\u6589\u6B6F\u7ADC\u4E80')
    expect(res.afterMetrics.sjisUnencodableCount).toBe(0)
    expect(res.afterMetrics.cp932ExtCount).toBe(0)

    const waveInput = '10:00\uFF5E18:00'
    const waveRes = cleanText(waveInput, getPresetOptions('standard'))
    expect(waveRes.cleanedText).toBe(waveInput)
    expect(waveRes.summary.totalReplacements).toBe(0)
  })

  it('keeps NFD katakana intact when converting to halfwidth or fullwidth, and aligns X-ray badge labels with active options (L-20)', () => {
    const nfdKana = '\u30AB\u3099\u30AD\u3099\u30CF\u309A'
    const toHalf = cleanText(
      nfdKana,
      getPresetOptions('standard', { katakanaWidth: 'halfwidth' })
    )
    expect(toHalf.cleanedText).toBe('\uFF76\uFF9E\uFF77\uFF9E\uFF8A\uFF9F')
    expect(toHalf.cleanedText).not.toContain('\u3099')
    expect(toHalf.cleanedText).not.toContain('\u309A')

    const stdInspect = inspectTextIssues('\u3231\u2460', {
      buildSegments: true,
      options: getPresetOptions('standard'),
    })
    const stdLabels = stdInspect.segments
      .filter((s) => s.kind === 'issue')
      .map((s) => s.badgeLabel)
    expect(stdLabels.every((l) => l.includes('(\u7DAD\u6301)'))).toBe(true)

    const formInspect = inspectTextIssues('\u3231\u2460', {
      buildSegments: true,
      options: getPresetOptions('form-csv'),
    })
    const formLabels = formInspect.segments
      .filter((s) => s.kind === 'issue')
      .map((s) => s.badgeLabel)
    expect(formLabels).toContain('[\u6A5F\u7A2E\u4F9D\u5B58:\u3231->(\u682A)]')
    expect(formLabels).toContain('[\u6A5F\u7A2E\u4F9D\u5B58:\u2460->(1)]')
  })

  it('caps X-ray DOM segments on >20,000 code points while inspecting full text counts', () => {
    const longInput = `${'\u3042'.repeat(20050)}\u200B`
    const inspection = inspectTextIssues(longInput, { buildSegments: true })

    expect(inspection.truncated).toBe(true)
    expect(inspection.counts.zeroWidth).toBe(1)
  })

  it('is idempotent across all presets (including interleaved invisibles, halfwidth kana+NFD, and variant kanji)', () => {
    // 明示的エッジケース（監査指摘反例の結合検証）
    const edgeInputs = [
      '\uFF76\u3099', // 半角ｶ + 結合濁点
      '1\u200B\u30FC2', // 数字間の長音符にZWSP混入
      '\u304B\u200B\u3099', // か + ZWSP + 結合濁点
      '\uFF76\u200B\uFF9E', // ｶ + ZWSP + ﾞ
      '\u2EEB\u2EED\u2EEE', // CJK部首補助 -> 旧字 -> 新字の2段階
    ]
    for (const preset of ['standard', 'form-csv', 'ai-code', 'inspect-only'] as const) {
      for (const convertVariantKanji of [false, true]) {
        const opts = getPresetOptions(preset, {
          convertVariantKanji: preset === 'inspect-only' ? false : convertVariantKanji,
        })
        for (const edge of edgeInputs) {
          const once = cleanText(edge, opts).cleanedText
          const twice = cleanText(once, opts).cleanedText
          expect(twice).toBe(once)
        }
      }
    }

    const presets = ['standard', 'form-csv', 'ai-code', 'inspect-only'] as const
    const sampleChars = fc.constantFrom(
      'a',
      'A',
      '1',
      '\uFF11',
      '\uFF21',
      '\u304B',
      '\u3099',
      '\u309A',
      '\uFF76',
      '\uFF9E',
      '\u200B',
      '\u00A0',
      '\u2F24',
      '\u2EEB',
      '\u2460',
      '\u3231',
      '\u2212',
      '\u30FC',
      '\u301C',
      '\uFF5E',
      '\u9AD9',
      '\u201C',
      '\n',
      ' '
    )

    for (const preset of presets) {
      for (const convertVariantKanji of [false, true]) {
        const opts = getPresetOptions(preset, {
          convertVariantKanji: preset === 'inspect-only' ? false : convertVariantKanji,
        })
        fc.assert(
          fc.property(fc.array(sampleChars, { maxLength: 60 }), (arr) => {
            const text = arr.join('')
            const once = cleanText(text, opts).cleanedText
            const twice = cleanText(once, opts).cleanedText
            expect(twice).toBe(once)
          }),
          { numRuns: 300 }
        )
      }
    }
  })
})

// ツールページ「実際に変換した結果」の表と同じ値。変換処理を変えて失敗したら、ページの説明も見直すこと（ADR-007 §3-2）。
describe('text-cleaner trial table on the tool page', () => {
  it('fixes every case in the "fixed" table with the form-csv preset', () => {
    const rows = buildTextCleanerTrialRows(TEXT_CLEANER_FIXED_TRIALS)
    expect(
      rows.map((r) => [
        r.id,
        r.inputNotation,
        r.outputNotation,
        r.graphemesBefore,
        r.graphemesAfter,
        r.sjisUnencodableBefore,
        r.sjisUnencodableAfter,
      ])
    ).toEqual([
      ['kangxi', '[U+2F24 \u2F24]阪支社', '大阪支社', 4, 4, 1, 0],
      ['zero-width', '山田[U+200B]太郎', '山田太郎', 5, 4, 1, 0],
      ['nbsp', '東京都[U+00A0]千代田区', '東京都 千代田区', 8, 8, 1, 0],
      ['phone', '０３−１２３４ー５６７８', '03-1234-5678', 12, 12, 0, 0],
      ['circled', '第1条①', '第1条(1)', 4, 6, 0, 0],
      ['nfd', 'か[U+3099]っちり', 'がっちり', 4, 4, 1, 0],
    ])
    expect(rows.every((r) => r.changed)).toBe(true)
  })

  it('documents what the form-csv preset leaves as is or makes longer', () => {
    const rows = buildTextCleanerTrialRows(TEXT_CLEANER_LIMIT_TRIALS)
    expect(
      rows.map((r) => [
        r.id,
        r.outputNotation,
        r.graphemesBefore,
        r.graphemesAfter,
        r.sjisUnencodableAfter,
      ])
    ).toEqual([
      ['kabu', '(株)テスト商事', 6, 8, 0],
      ['superscript', '面積10m²', 6, 6, 1],
      ['ivs', '葛[U+E0100]飾区', 3, 3, 1],
      ['hashigo', '髙橋', 2, 2, 0],
    ])
  })
})
