import { describe, expect, it } from 'vitest'
import {
  JP_REGEX_PRESETS,
  MAX_HIGH_RISK_REDOS_TEXT_LENGTH,
  MAX_MATCH_COUNT,
  MAX_TEST_TEXT_LENGTH,
  analyzeRegexSafety,
  buildCodeSnippets,
  computeCorporateCheckDigit,
  decodeReplacementEscapes,
  escapeJsRegexLiteral,
  evaluateRegex,
  inspectCorporateOrInvoiceNumber,
  normalizeRegexFlags,
} from '../regex-tester-jp'

describe('regex-tester-jp pure logic', () => {
  it('computes National Tax Agency corporate number MOD 9 check digit accurately (1..9, never 0)', () => {
    // 国税庁: 7000012050002 -> 基礎番号 000012050002 -> 検査数字 7
    expect(computeCorporateCheckDigit('000012050002')).toBe(7)
    // デジタル庁: 8000012010038 -> 基礎番号 000012010038 -> 検査数字 8
    expect(computeCorporateCheckDigit('000012010038')).toBe(8)
    // 総和 mod 9 === 0 のケース（全桁0: 9 - 0 = 9、0にはならない）
    expect(computeCorporateCheckDigit('000000000000')).toBe(9)
    // 総和 mod 9 === 8 のケース（右端 n=1 が 8: 9 - 8 = 1）
    expect(computeCorporateCheckDigit('000000000008')).toBe(1)
    expect(computeCorporateCheckDigit('12345')).toBeNull()
  })

  it('inspects both 13-digit corporate numbers and T+13-digit invoice numbers with verification disclaimer', () => {
    const validCorp = inspectCorporateOrInvoiceNumber('7000012050002')
    expect(validCorp?.kind).toBe('corporate')
    expect(validCorp?.validCheckDigit).toBe(true)
    expect(validCorp?.expectedDigit).toBe(7)
    expect(validCorp?.summary).toContain('国税庁公表サイト要照合')

    const invalidCorp = inspectCorporateOrInvoiceNumber('6000012050002')
    expect(invalidCorp?.kind).toBe('corporate')
    expect(invalidCorp?.validCheckDigit).toBe(false)
    expect(invalidCorp?.expectedDigit).toBe(7)

    const leadingZeroCorp = inspectCorporateOrInvoiceNumber('0000012050002')
    expect(leadingZeroCorp?.validCheckDigit).toBe(false)
    expect(leadingZeroCorp?.summary).toContain('0 は使用されません')

    const validInvoice = inspectCorporateOrInvoiceNumber('T7000012050002')
    expect(validInvoice?.kind).toBe('invoice')
    expect(validInvoice?.validCheckDigit).toBe(true)
    expect(validInvoice?.summary).toContain('国税庁公表サイト要照合')

    const mismatchInvoice = inspectCorporateOrInvoiceNumber('T6000012050002')
    expect(mismatchInvoice?.kind).toBe('invoice')
    expect(mismatchInvoice?.validCheckDigit).toBe(false)
    expect(mismatchInvoice?.summary).toContain('個人事業者の登録番号')

    expect(inspectCorporateOrInvoiceNumber('090-1234-5678')).toBeNull()
  })

  it('validates all 10 Japanese business presets against positive samples and rejects negative traps', () => {
    expect(JP_REGEX_PRESETS.length).toBeGreaterThanOrEqual(10)
    for (const preset of JP_REGEX_PRESETS) {
      const res = evaluateRegex({
        pattern: preset.pattern,
        flags: preset.flags,
        testText: preset.sampleText,
        replacement: preset.sampleReplacement,
      })
      expect(res.isValid, `Preset ${preset.id} failed to compile`).toBe(true)
      expect(
        res.totalMatchCount,
        `Preset ${preset.id} produced 0 matches on its own sampleText`
      ).toBeGreaterThan(0)
    }

    const byId = new Map(JP_REGEX_PRESETS.map((p) => [p.id, p]))

    // インボイス・法人番号: 末尾英字結合を誤抽出しないこと
    const inv = byId.get('invoice-number')!
    expect(
      evaluateRegex({
        pattern: inv.pattern,
        flags: inv.flags,
        testText: 'T7000012050002X t7000012050002 T700001205000',
      }).totalMatchCount
    ).toBe(0)

    const corp = byId.get('corporate-number')!
    expect(
      evaluateRegex({
        pattern: corp.pattern,
        flags: corp.flags,
        testText: '7000012050002ABC 0123456789012',
      }).totalMatchCount
    ).toBe(0)

    // 郵便番号: 電話番号の一部や連続数字内を誤抽出しないこと
    const postal = byId.get('postal-code')!
    expect(
      evaluateRegex({
        pattern: postal.pattern,
        flags: postal.flags,
        testText: '0123-4567 99100-8978 100-89',
      }).totalMatchCount
    ).toBe(0)

    // 日付: ゼロ埋め和暦・1900年代西暦に一致し、令和0年や連続数字結合を拒否すること
    const datePreset = byId.get('jp-date-wareki')!
    const dateHits = evaluateRegex({
      pattern: datePreset.pattern,
      flags: datePreset.flags,
      testText: '令和08年04月01日 / 1995/05/12 / NG: 令和0年1月1日 92026/04/015',
    })
    expect(dateHits.matches.map((m) => m.matchText)).toEqual([
      '令和08年04月01日',
      '1995/05/12',
    ])

    // 電話番号: 桁不足の 090-1-234 を拒否すること
    const phonePreset = byId.get('jp-phone')!
    expect(
      evaluateRegex({
        pattern: phonePreset.pattern,
        flags: phonePreset.flags,
        testText: '090-1-234 09012345678',
      }).totalMatchCount
    ).toBe(0)
  })

  it('prevents infinite loops on zero-length matches, handles empty string matches, and computes codepoint columns for surrogate pairs', () => {
    const zeroLen = evaluateRegex({
      pattern: '^',
      flags: 'gm',
      testText: '1行目\n𠮷野家\n3行目',
    })
    expect(zeroLen.isValid).toBe(true)
    expect(zeroLen.totalMatchCount).toBe(3)
    expect(zeroLen.matches.every((m) => m.isZeroLength)).toBe(true)
    expect(zeroLen.matches.map((m) => m.line)).toEqual([1, 2, 3])

    // 空文字列へのゼロ長一致でもハイライトと置換が矛盾しないこと
    const emptyAnchor = evaluateRegex({
      pattern: '^',
      flags: 'g',
      testText: '',
      replacement: 'HEAD',
    })
    expect(emptyAnchor.totalMatchCount).toBe(1)
    expect(emptyAnchor.segments).toEqual([
      { type: 'zero-match', text: '', matchIndex: 0 },
    ])
    expect(emptyAnchor.replacementOutput).toBe('HEAD')

    // サロゲートペア後の列番号がコードポイント単位（2文字目）で返ること
    const surrogateCol = evaluateRegex({
      pattern: '田',
      flags: 'gu',
      testText: '𠮷田商事',
    })
    expect(surrogateCol.matches[0]?.start).toBe(2) // UTF-16 offset
    expect(surrogateCol.matches[0]?.column).toBe(2) // コードポイント列番号

    const emptyQuant = evaluateRegex({
      pattern: 'a*',
      flags: 'gu',
      testText: '𠮷a𠮷',
    })
    expect(emptyQuant.isValid).toBe(true)
    expect(emptyQuant.matches.some((m) => m.matchText === 'a')).toBe(true)
  })

  it('blocks high-risk ReDoS (nested quantifier & ambiguous alternation >20 chars) without false-blocking safe IPv4/MAC patterns', () => {
    // (a+)+$ および (a|aa)+$ を High 検知し、35文字入力を即ブロックすること
    expect(
      analyzeRegexSafety('(a+)+$', 'g').some((w) => w.code === 'nested-quantifier')
    ).toBe(true)
    expect(
      analyzeRegexSafety('(a|aa)+$', 'g').some(
        (w) => w.code === 'ambiguous-alternation'
      )
    ).toBe(true)

    // 20文字以内の極短テキストは警告を出しつつ評価可
    const shortRedos = evaluateRegex({
      pattern: '(a+)+$',
      flags: '',
      testText: 'aaaa',
    })
    expect(shortRedos.isValid).toBe(true)
    expect(shortRedos.totalMatchCount).toBe(1)
    expect(shortRedos.warnings.some((w) => w.code === 'nested-quantifier')).toBe(
      true
    )

    // 20文字超（例: 35文字）の高リスク ReDoS は安全ガードで停止＆置換出力空
    const blockedNested = evaluateRegex({
      pattern: '(a+)+$',
      flags: '',
      testText: `${'a'.repeat(MAX_HIGH_RISK_REDOS_TEXT_LENGTH + 15)}!`,
    })
    expect(blockedNested.isValid).toBe(false)
    expect(blockedNested.errorHint).toContain('安全ガードが作動')
    expect(blockedNested.replacementOutput).toBe('')
    expect(blockedNested.replacementSkippedReason).toBeTruthy()

    const blockedAlt = evaluateRegex({
      pattern: '(a|aa)+$',
      flags: '',
      testText: `${'a'.repeat(35)}!`,
    })
    expect(blockedAlt.isValid).toBe(false)
    expect(blockedAlt.errorHint).toContain('安全ガードが作動')

    // 線形時間 O(N) で安全な IPv4 / MAC / 固定長反復は誤検知・誤ブロックしないこと
    const ipv4Pattern = '(?:\\d{1,3}\\.){3}\\d{1,3}'
    const macPattern = '(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}'
    expect(
      analyzeRegexSafety(ipv4Pattern, 'g').some(
        (w) => w.code === 'nested-quantifier'
      )
    ).toBe(false)
    expect(
      analyzeRegexSafety(macPattern, 'g').some(
        (w) => w.code === 'nested-quantifier'
      )
    ).toBe(false)
    expect(
      analyzeRegexSafety('(\\d{2})+', 'g').some(
        (w) => w.code === 'nested-quantifier'
      )
    ).toBe(false)

    const longLog = `${'INFO req '.repeat(80)}192.168.10.25 aa:bb:cc:dd:ee:ff`
    const ipv4Eval = evaluateRegex({
      pattern: ipv4Pattern,
      flags: 'g',
      testText: longLog,
    })
    expect(ipv4Eval.isValid).toBe(true)
    expect(ipv4Eval.matches[0]?.matchText).toBe('192.168.10.25')

    // 文字クラス内の [.*.*] は overlapping-wildcard 誤検知しないこと
    expect(
      analyzeRegexSafety('[.*.*]+', 'g').some(
        (w) => w.code === 'overlapping-wildcard'
      )
    ).toBe(false)
    expect(
      analyzeRegexSafety('\\w+\\w+', 'g').some(
        (w) => w.code === 'overlapping-wildcard'
      )
    ).toBe(true)
  })

  it('surfaces helpful Japanese range & Unicode property hints ([一-龠], [ァ-ン], \\p without u)', () => {
    const kanjiWarn = analyzeRegexSafety('[一-龠]+', 'g')
    expect(kanjiWarn.some((w) => w.code === 'kanji-range-pitfall')).toBe(true)

    const kanaWarn = analyzeRegexSafety('^[ァ-ン]+$', 'g')
    expect(kanaWarn.some((w) => w.code === 'katakana-range-pitfall')).toBe(true)

    const missingU = analyzeRegexSafety('\\p{Script=Han}+', 'g')
    expect(missingU.some((w) => w.code === 'missing-unicode-flag')).toBe(true)
  })

  it('handles named captures, replacement escapes, literal $$, non-g/y flags, and stops replacement on >1000 matches or syntax error', () => {
    const res = evaluateRegex({
      pattern: '(?<area>0\\d{1,3})-(?<mid>\\d{2,4})-(?<last>\\d{4})',
      flags: 'g',
      testText: '連絡先: 03-1234-5678 / 06-9876-5432',
      replacement: '$$$<area>-****-$<last>\\n',
      interpretEscapes: true,
    })
    expect(res.isValid).toBe(true)
    expect(res.totalMatchCount).toBe(2)
    expect(res.matches[0].captures).toEqual(['03', '1234', '5678'])
    expect(res.matches[0].namedGroups).toEqual({
      area: '03',
      mid: '1234',
      last: '5678',
    })
    expect(res.extractedLines).toBe('03-1234-5678\n06-9876-5432')
    expect(res.replacementOutput).toContain('$03-****-5678\n')
    expect(decodeReplacementEscapes('A\\tB\\nC\\\\D')).toBe('A\tB\nC\\D')

    // interpretEscapes: false では \n がリテラル保持される
    const rawEscape = evaluateRegex({
      pattern: 'a',
      flags: 'g',
      testText: 'a',
      replacement: 'X\\nY',
      interpretEscapes: false,
    })
    expect(rawEscape.replacementOutput).toBe('X\\nY')

    // 非g（y単独含む）では先頭1件のみ一致・置換で整合
    const stickyOnly = evaluateRegex({
      pattern: 'a',
      flags: 'y',
      testText: 'aaa',
      replacement: 'b',
    })
    expect(stickyOnly.totalMatchCount).toBe(1)
    expect(stickyOnly.replacementOutput).toBe('baa')

    // 1,000件超では未置換生データの誤コピー防止のため置換出力を停止する
    const manyMatches = evaluateRegex({
      pattern: 'a',
      flags: 'g',
      testText: 'a'.repeat(MAX_MATCH_COUNT + 50),
      replacement: 'X',
    })
    expect(manyMatches.truncatedMatches).toBe(true)
    expect(manyMatches.replacementOutput).toBe('')
    expect(manyMatches.replacementSkippedReason).toContain('誤コピーを防ぐ')

    // 50,000文字超入力では truncatedInput と省略文字数を返す
    const oversized = evaluateRegex({
      pattern: 'Z',
      flags: 'g',
      testText: `${'a'.repeat(MAX_TEST_TEXT_LENGTH)}ZZZ`,
    })
    expect(oversized.truncatedInput).toBe(true)
    expect(oversized.omittedInputChars).toBe(3)
    expect(oversized.totalMatchCount).toBe(0)
  })

  it('escapes JS regex literals safely and generates Python/RE2 snippets with compatibility diagnostics', () => {
    // \\/（リテラルバックスラッシュ + スラッシュ）が正しくエスケープされること
    expect(escapeJsRegexLiteral('https://example.com/a\\\\/b')).toBe(
      'https:\\/\\/example.com\\/a\\\\\\/b'
    )

    const invSnippets = buildCodeSnippets(
      '(?<![A-Za-z0-9])T(?<digits>\\d{13})(?![A-Za-z0-9])',
      'gi'
    )
    expect(invSnippets.python).toContain('(?P<digits>\\\\d{13})')
    expect(invSnippets.pythonNotes.some((n) => n.includes('(?P<name>)'))).toBe(
      true
    )
    expect(invSnippets.spreadsheet).toContain('(?i)')
    expect(
      invSnippets.spreadsheetNotes.some((n) => n.includes('RE2'))
    ).toBe(true)
    expect(
      invSnippets.spreadsheetNotes.some((n) => n.includes('REGEXEXTRACT'))
    ).toBe(true)

    const kanjiSnippets = buildCodeSnippets('[\\p{Script=Han}々]+', 'gu')
    expect(
      kanjiSnippets.pythonNotes.some((n) => n.includes('regex モジュール'))
    ).toBe(true)
    expect(kanjiSnippets.spreadsheet).toContain('[\\p{Han}々]+')
  })

  it('returns clear Japanese hints on invalid regex syntax and normalizes conflicting u+v flags', () => {
    const unclosed = evaluateRegex({
      pattern: '(abc',
      flags: 'g',
      testText: 'abc',
    })
    expect(unclosed.isValid).toBe(false)
    expect(unclosed.errorHint).toContain('丸括弧')
    expect(unclosed.replacementOutput).toBe('')
    expect(unclosed.replacementSkippedReason).toBeTruthy()

    const norm = normalizeRegexFlags('gguvim')
    expect(norm.flags).toBe('gimv')
    expect(norm.hadConflictingUnicodeFlags).toBe(true)
  })
})
