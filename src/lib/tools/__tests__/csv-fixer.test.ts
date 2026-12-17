import { describe, expect, it } from 'vitest'
import {
  CSV_FIXED_TRIALS,
  CSV_LIMIT_TRIALS,
  buildCsvTrialRows,
  createSampleShiftJisCsvBytes,
  findSjisUnencodableChars,
  decodeAndParseCsvBytes,
  encodeTransformedCsv,
  parseDelimitedText,
  transformCsvRows,
} from '../csv-fixer'

describe('csv-fixer', () => {
  it('auto-detects and decodes Shift-JIS sample bytes cleanly into Japanese rows', () => {
    const sjisBytes = createSampleShiftJisCsvBytes()
    const parsed = decodeAndParseCsvBytes(sjisBytes, 'AUTO')

    expect(parsed.detectedEncoding).toBe('SJIS')
    expect(parsed.headers).toEqual([
      '顧客ID',
      '氏名',
      'メールアドレス',
      '部署名',
      '契約金額',
    ])
    expect(parsed.rows[1][1]).toBe('佐藤 花子')
    expect(parsed.totalRows).toBe(4)
  })

  it('parses RFC-4180 quoted commas, escaped quotes, and embedded newlines', () => {
    const raw =
      '項目,メモ\r\n"A, 1","改行を\n含む""引用""テスト"\r\nB2,通常値'
    const rows = parseDelimitedText(raw, ',')
    expect(rows).toEqual([
      ['項目', 'メモ'],
      ['A, 1', '改行を\n含む"引用"テスト'],
      ['B2', '通常値'],
    ])
  })

  it('masks and drops selected columns and encodes UTF-8 with BOM (0xEF 0xBB 0xBF)', () => {
    const rows = [
      ['ID', '氏名', 'メール', '金額'],
      ['1', '田中', 'tanaka@example.com', '5000'],
    ]
    const transformed = transformCsvRows(rows, ['keep', 'mask', 'drop', 'keep'])
    expect(transformed).toEqual([
      ['ID', '氏名', '金額'],
      ['1', '***', '5000'],
    ])

    const encoded = encodeTransformedCsv(transformed, 'utf8-bom')
    expect(encoded.bytes[0]).toBe(0xef)
    expect(encoded.bytes[1]).toBe(0xbb)
    expect(encoded.bytes[2]).toBe(0xbf)

    const decodedBack = decodeAndParseCsvBytes(encoded.bytes, 'AUTO')
    expect(decodedBack.detectedEncoding).toBe('UTF8_BOM')
    expect(decodedBack.rows).toEqual(transformed)
  })
})

describe('findSjisUnencodableChars', () => {
  it('lists characters that Shift-JIS output would replace with "?" in order of appearance', () => {
    const rows = [
      ['氏名', '金額'],
      ['𠮷田', '¥1200'],
      ['髙橋①㈱', '¥300'],
      ['質問?', '4月—6月'],
    ]
    expect(findSjisUnencodableChars(rows)).toEqual([
      { char: '𠮷', codePoint: 'U+20BB7', count: 1 },
      { char: '¥', codePoint: 'U+00A5', count: 2 },
      { char: '—', codePoint: 'U+2014', count: 1 },
    ])
  })

  it('returns nothing for text that Shift-JIS can hold, including CP932 extensions', () => {
    expect(findSjisUnencodableChars([['髙橋', '①', '㈱', 'ｶﾅ', '～', 'Ⅲ', 'a?b']])).toEqual([])
  })
})

// ツールページ「実際に変換した結果」と同じ値。変換処理を変えて失敗したら、ページの説明も見直すこと（ADR-007 §3-2）。
describe('csv-encoding-fixer trial table on the tool page', () => {
  it('detects each source encoding and keeps every cell in the "fixed" examples', () => {
    const rows = buildCsvTrialRows(CSV_FIXED_TRIALS)
    expect(
      rows.map((r) => [r.id, r.detectedLabel, r.outputHeadHex, r.rowCount, r.columnCount, r.changed])
    ).toEqual([
      ['sjis-to-bom', 'Shift-JIS', 'EF BB BF', 2, 2, false],
      ['utf8-add-bom', 'UTF-8（BOMなし）', 'EF BB BF', 2, 2, false],
      ['eucjp', 'EUC-JP', 'EF BB BF', 2, 2, false],
      ['quoted', 'UTF-8（BOMなし）', 'EF BB BF', 3, 2, false],
    ])
    expect(rows[3].outputPreview).toBe(
      '氏名 | 住所 / 佐藤 | 東京都千代田区1-1[改行]ビル2F / 鈴木 | 大阪市北区, 梅田'
    )
  })

  it('documents what Shift-JIS output loses and what Excel still changes', () => {
    const rows = buildCsvTrialRows(CSV_LIMIT_TRIALS)
    expect(
      rows.map((r) => [r.id, r.outputPreview, r.lostChars.map((c) => c.codePoint), r.changed])
    ).toEqual([
      ['sjis-surrogate', '氏名 / ?田 太郎', ['U+20BB7'], true],
      ['sjis-yen', '品目 | 金額 / コピー用紙 | ?1200', ['U+00A5'], true],
      ['sjis-dash', '件名 | 期間 / 定例会 | 4月?6月', ['U+2014'], true],
      ['leading-zero', '郵便番号 | 電話 / 0010010 | 0312345678', [], false],
    ])
  })
})
