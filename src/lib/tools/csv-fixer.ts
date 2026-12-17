import Encoding from 'encoding-japanese'

export type SupportedSourceEncoding =
  | 'AUTO'
  | 'SJIS'
  | 'UTF8'
  | 'EUCJP'
  | 'JIS'
  | 'UTF16'

export type TargetOutputFormat = 'utf8-bom' | 'utf8' | 'sjis' | 'json'

export type ColumnAction = 'keep' | 'mask' | 'drop'

export interface DecodedCsvResult {
  detectedEncoding: string
  appliedEncoding: string
  delimiter: ',' | '\t'
  rows: string[][]
  headers: string[]
  totalRows: number
}

export function detectBytesEncoding(bytes: Uint8Array): string {
  if (bytes.length === 0) return 'UTF8'
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    return 'UTF8_BOM'
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return 'UTF16LE'
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return 'UTF16BE'
  }
  const detected = Encoding.detect(bytes)
  return detected || 'UTF8'
}

export function decodeBytesToText(
  bytes: Uint8Array,
  sourceEncoding: SupportedSourceEncoding = 'AUTO'
): { text: string; detectedEncoding: string; appliedEncoding: string } {
  const detectedEncoding = detectBytesEncoding(bytes)
  const resolved =
    sourceEncoding === 'AUTO'
      ? detectedEncoding === 'UTF8_BOM'
        ? 'UTF8'
        : detectedEncoding === 'BINARY'
          ? 'SJIS'
          : detectedEncoding
      : sourceEncoding

  let slice = bytes
  if (resolved === 'UTF8' && detectedEncoding === 'UTF8_BOM') {
    slice = bytes.subarray(3)
  }

  if (resolved === 'UTF8' || resolved === 'ASCII') {
    const decoder = new TextDecoder('utf-8', { fatal: false })
    return {
      text: decoder.decode(slice),
      detectedEncoding,
      appliedEncoding: resolved,
    }
  }

  if (resolved === 'UTF16' || resolved === 'UTF16LE' || resolved === 'UTF16BE') {
    const encName = resolved === 'UTF16BE' ? 'utf-16be' : 'utf-16le'
    const cleanSlice =
      detectedEncoding === 'UTF16LE' || detectedEncoding === 'UTF16BE'
        ? bytes.subarray(2)
        : bytes
    const decoder = new TextDecoder(encName, { fatal: false })
    return {
      text: decoder.decode(cleanSlice),
      detectedEncoding,
      appliedEncoding: resolved,
    }
  }

  const unicodeCodes = Encoding.convert(slice, {
    to: 'UNICODE',
    from: resolved as Encoding.EncodingType,
    type: 'array',
  }) as number[]

  return {
    text: Encoding.codeToString(unicodeCodes),
    detectedEncoding,
    appliedEncoding: resolved,
  }
}

export function inferDelimiter(text: string): ',' | '\t' {
  const firstLine = text.split(/\r?\n/)[0] || ''
  const commaCount = (firstLine.match(/,/g) || []).length
  const tabCount = (firstLine.match(/\t/g) || []).length
  return tabCount > commaCount ? '\t' : ','
}

export function parseDelimitedText(
  text: string,
  delimiter: ',' | '\t' = ','
): string[][] {
  if (!text) return []
  const normalized = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]
    const next = normalized[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"'
        i += 1
      } else if (ch === '"') {
        inQuotes = false
      } else {
        currentField += ch
      }
      continue
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true
    } else if (ch === delimiter) {
      currentRow.push(currentField)
      currentField = ''
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField)
      rows.push(currentRow)
      currentRow = []
      currentField = ''
      i += 1
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField)
      rows.push(currentRow)
      currentRow = []
      currentField = ''
    } else {
      currentField += ch
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField)
    rows.push(currentRow)
  }

  return rows.filter((r) => !(r.length === 1 && r[0] === ''))
}

export function decodeAndParseCsvBytes(
  bytes: Uint8Array,
  sourceEncoding: SupportedSourceEncoding = 'AUTO',
  forcedDelimiter?: ',' | '\t'
): DecodedCsvResult {
  const { text, detectedEncoding, appliedEncoding } = decodeBytesToText(
    bytes,
    sourceEncoding
  )
  const delimiter = forcedDelimiter ?? inferDelimiter(text)
  const rows = parseDelimitedText(text, delimiter)
  const headers = rows[0] ? [...rows[0]] : []
  return {
    detectedEncoding,
    appliedEncoding,
    delimiter,
    rows,
    headers,
    totalRows: rows.length,
  }
}

function maskCellValue(value: string): string {
  if (!value) return ''
  return '***'
}

export function transformCsvRows(
  rows: string[][],
  columnActions: ColumnAction[]
): string[][] {
  if (rows.length === 0) return []
  const maxCols = Math.max(...rows.map((r) => r.length), columnActions.length)

  return rows.map((row, rowIndex) => {
    const outRow: string[] = []
    for (let col = 0; col < maxCols; col++) {
      const action = columnActions[col] || 'keep'
      if (action === 'drop') continue
      const cell = row[col] ?? ''
      if (rowIndex === 0) {
        outRow.push(cell)
      } else if (action === 'mask') {
        outRow.push(maskCellValue(cell))
      } else {
        outRow.push(cell)
      }
    }
    return outRow
  })
}

function serializeCsvCell(cell: string): string {
  if (/[",\r\n\t]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`
  }
  return cell
}

export function serializeCsvRows(rows: string[][]): string {
  return rows
    .map((row) => row.map(serializeCsvCell).join(','))
    .join('\r\n')
}

export function encodeTransformedCsv(
  rows: string[][],
  format: TargetOutputFormat
): { bytes: Uint8Array; mimeType: string; extension: string } {
  if (format === 'json') {
    const [headers = [], ...dataRows] = rows
    const objects = dataRows.map((r) => {
      const obj: Record<string, string> = {}
      headers.forEach((h, idx) => {
        const key = h || `col_${idx + 1}`
        obj[key] = r[idx] ?? ''
      })
      return obj
    })
    const encoder = new TextEncoder()
    return {
      bytes: encoder.encode(JSON.stringify(objects, null, 2)),
      mimeType: 'application/json;charset=utf-8',
      extension: 'json',
    }
  }

  const csvText = serializeCsvRows(rows)

  if (format === 'sjis') {
    const codes = Encoding.stringToCode(csvText)
    const sjisArray = Encoding.convert(codes, {
      to: 'SJIS',
      from: 'UNICODE',
      type: 'array',
    }) as number[]
    return {
      bytes: new Uint8Array(sjisArray),
      mimeType: 'text/csv;charset=shift_jis',
      extension: 'csv',
    }
  }

  const encoder = new TextEncoder()
  const utf8Bytes = encoder.encode(csvText)
  if (format === 'utf8-bom') {
    const withBom = new Uint8Array(3 + utf8Bytes.length)
    withBom.set([0xef, 0xbb, 0xbf], 0)
    withBom.set(utf8Bytes, 3)
    return {
      bytes: withBom,
      mimeType: 'text/csv;charset=utf-8',
      extension: 'csv',
    }
  }

  return {
    bytes: utf8Bytes,
    mimeType: 'text/csv;charset=utf-8',
    extension: 'csv',
  }
}

export function createSampleShiftJisCsvBytes(): Uint8Array {
  const sampleText = [
    '顧客ID,氏名,メールアドレス,部署名,契約金額',
    'C-101,佐藤 花子,hanako@example.co.jp,営業企画部,480000',
    'C-102,鈴木 一郎,ichiro@example.co.jp,システム開発部,920000',
    'C-103,高橋 美咲,misaki@example.co.jp,人事総務部,350000',
  ].join('\r\n')
  const codes = Encoding.stringToCode(sampleText)
  const sjis = Encoding.convert(codes, {
    to: 'SJIS',
    from: 'UNICODE',
    type: 'array',
  }) as number[]
  return new Uint8Array(sjis)
}

export interface SjisUnencodableChar {
  char: string
  codePoint: string
  count: number
}

const sjisEncodableCache = new Map<string, boolean>()

function isSjisEncodable(char: string): boolean {
  const cached = sjisEncodableCache.get(char)
  if (cached !== undefined) return cached
  const out = Encoding.convert(Encoding.stringToCode(char), {
    to: 'SJIS',
    from: 'UNICODE',
    type: 'array',
  }) as number[]
  // encoding-japanese は表せない文字を 0x3F（?）に置き換える。
  const ok = char === '?' || !out.includes(0x3f)
  sjisEncodableCache.set(char, ok)
  return ok
}

/**
 * Shift-JIS で書き出すと「?」に置き換わる文字を、出現順に数える。
 * 出力形式に Shift-JIS を選んだときの警告に使う。
 */
export function findSjisUnencodableChars(rows: string[][]): SjisUnencodableChar[] {
  const found = new Map<string, SjisUnencodableChar>()
  for (const row of rows) {
    for (const cell of row) {
      for (const char of cell) {
        if (char.charCodeAt(0) < 0x80) continue
        const hit = found.get(char)
        if (hit) {
          hit.count += 1
          continue
        }
        if (isSjisEncodable(char)) continue
        const cp = char.codePointAt(0) ?? 0
        found.set(char, {
          char,
          codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
          count: 1,
        })
      }
    }
  }
  return [...found.values()]
}

export type CsvTrialSourceEncoding = 'SJIS' | 'UTF8' | 'EUCJP'

export interface CsvTrialCase {
  id: string
  scene: string
  sourceEncoding: CsvTrialSourceEncoding
  inputText: string
  outputFormat: Exclude<TargetOutputFormat, 'json'>
  note: string
}

export interface CsvTrialRow {
  id: string
  scene: string
  sourceLabel: string
  detectedLabel: string
  outputLabel: string
  inputPreview: string
  outputPreview: string
  rowCount: number
  columnCount: number
  outputHeadHex: string
  lostChars: SjisUnencodableChar[]
  changed: boolean
  note: string
}

const ENCODING_LABELS: Record<string, string> = {
  SJIS: 'Shift-JIS',
  UTF8: 'UTF-8（BOMなし）',
  UTF8_BOM: 'UTF-8（BOM付き）',
  EUCJP: 'EUC-JP',
  JIS: 'JIS',
  UTF16LE: 'UTF-16',
  UTF16BE: 'UTF-16',
  ASCII: 'ASCII（英数字のみ）',
}

const OUTPUT_LABELS: Record<Exclude<TargetOutputFormat, 'json'>, string> = {
  'utf8-bom': 'UTF-8（BOM付き）',
  utf8: 'UTF-8（BOMなし）',
  sjis: 'Shift-JIS',
}

function encodeTrialInput(text: string, encoding: CsvTrialSourceEncoding): Uint8Array {
  if (encoding === 'UTF8') return new TextEncoder().encode(text)
  return new Uint8Array(
    Encoding.convert(Encoding.stringToCode(text), {
      to: encoding,
      from: 'UNICODE',
      type: 'array',
    }) as number[]
  )
}

function previewRows(rows: string[][]): string {
  return rows
    .map((row) => row.map((cell) => cell.replace(/\r?\n/g, '[改行]')).join(' | '))
    .join(' / ')
}

/**
 * ツールページに載せる「実際に変換した結果」の入力。
 * 出力はビルド時にツールと同じ関数で求めるため、ページと変換処理がずれない。
 * 値は csv-fixer.test.ts で固定し、変換処理を変えたらページの説明も見直す（ADR-007 §3-2）。
 */
export const CSV_FIXED_TRIALS: CsvTrialCase[] = [
  {
    id: 'sjis-to-bom',
    scene: '会計ソフトから出した請求一覧',
    sourceEncoding: 'SJIS',
    inputText: '取引先名,請求額\r\n株式会社テスト,110000\r\n',
    outputFormat: 'utf8-bom',
    note: 'Shift-JISと判定し、BOM付きUTF-8に作り直した。UTF-8しか受け付けないクラウドサービスの取り込み画面にも、そのまま渡せる。',
  },
  {
    id: 'utf8-add-bom',
    scene: 'Webサービスから出した社員一覧',
    sourceEncoding: 'UTF8',
    inputText: '氏名,部署\r\n山本 恵子,営業部\r\n',
    outputFormat: 'utf8-bom',
    note: '中身は同じまま、先頭に3バイトのBOM（EF BB BF）を付けた。Windows版Excelでダブルクリックしても化けなくなる。',
  },
  {
    id: 'eucjp',
    scene: '古いサーバーから出した在庫表',
    sourceEncoding: 'EUCJP',
    inputText: '商品名,在庫\r\nボールペン,120\r\n',
    outputFormat: 'utf8-bom',
    note: 'EUC-JPも自動で判定した。EUC-JPのCSVはExcelでダブルクリックして開くと化けるため、BOM付きUTF-8にしておく。',
  },
  {
    id: 'quoted',
    scene: '住所にカンマと改行を含む名簿',
    sourceEncoding: 'UTF8',
    inputText:
      '氏名,住所\r\n佐藤,"東京都千代田区1-1\nビル2F"\r\n鈴木,"大阪市北区, 梅田"\r\n',
    outputFormat: 'utf8-bom',
    note: 'ダブルクォートで囲まれたカンマと改行をセルの一部として読み、3行2列のまま書き出した。カンマや改行で単純に区切る処理だと列や行がずれる。',
  },
]

/** 変換しても直らない、または注意が要る例。 */
export const CSV_LIMIT_TRIALS: CsvTrialCase[] = [
  {
    id: 'sjis-surrogate',
    scene: 'Shift-JISで出す顧客名簿の「𠮷」',
    sourceEncoding: 'UTF8',
    inputText: '氏名\r\n𠮷田 太郎\r\n',
    outputFormat: 'sjis',
    note: '「𠮷」（つちよし）はShift-JISにない文字で、「?」に置き換わる。出力形式でShift-JISを選ぶと、ツールが置き換わる文字を警告する。提出先がUTF-8を受け付けるならUTF-8で出す。',
  },
  {
    id: 'sjis-yen',
    scene: 'Macで入力した金額の「¥」',
    sourceEncoding: 'UTF8',
    inputText: '品目,金額\r\nコピー用紙,¥1200\r\n',
    outputFormat: 'sjis',
    note: 'Macで入力した半角の円記号（U+00A5）はShift-JISで表せず、「?1200」になる。全角の「￥」に置き換えるか、記号を外して数値だけにする。',
  },
  {
    id: 'sjis-dash',
    scene: 'Wordからコピーしたダッシュ',
    sourceEncoding: 'UTF8',
    inputText: '件名,期間\r\n定例会,4月—6月\r\n',
    outputFormat: 'sjis',
    note: 'Wordなどが入れるダッシュ（U+2014）もShift-JISでは「?」になる。「～」や「-」に直してから出す。',
  },
  {
    id: 'leading-zero',
    scene: '先頭が0の郵便番号と電話番号',
    sourceEncoding: 'UTF8',
    inputText: '郵便番号,電話\r\n0010010,0312345678\r\n',
    outputFormat: 'utf8-bom',
    note: 'ツールは値を変えずに書き出す。ただしExcelでダブルクリックして開くと数値とみなされ、先頭の0が消える。Excelの「データ」タブからテキストとして取り込むと残る。',
  },
]

export function buildCsvTrialRows(cases: CsvTrialCase[]): CsvTrialRow[] {
  return cases.map((c) => {
    const parsed = decodeAndParseCsvBytes(encodeTrialInput(c.inputText, c.sourceEncoding))
    const { bytes } = encodeTransformedCsv(parsed.rows, c.outputFormat)
    const back = decodeAndParseCsvBytes(
      bytes,
      c.outputFormat === 'sjis' ? 'SJIS' : 'UTF8'
    )
    const inputRows = parseDelimitedText(c.inputText, ',')
    return {
      id: c.id,
      scene: c.scene,
      sourceLabel: ENCODING_LABELS[c.sourceEncoding] ?? c.sourceEncoding,
      detectedLabel: ENCODING_LABELS[parsed.detectedEncoding] ?? parsed.detectedEncoding,
      outputLabel: OUTPUT_LABELS[c.outputFormat],
      inputPreview: previewRows(inputRows),
      outputPreview: previewRows(back.rows),
      rowCount: parsed.rows.length,
      columnCount: Math.max(0, ...parsed.rows.map((r) => r.length)),
      outputHeadHex: Array.from(bytes.subarray(0, 3))
        .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
        .join(' '),
      lostChars: c.outputFormat === 'sjis' ? findSjisUnencodableChars(parsed.rows) : [],
      changed: JSON.stringify(back.rows) !== JSON.stringify(inputRows),
      note: c.note,
    }
  })
}
