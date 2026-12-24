import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFStream,
  PDFString,
} from 'pdf-lib'
import { countImagesWithMetadata } from './pdf-image-metadata'
import { PHONE_PATTERN_RE, isValidJapanesePhone, toHalfWidthDigitText } from './jp-number-text'

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024
export const WARN_PDF_FILE_BYTES = 20 * 1024 * 1024
export const MAX_PDF_PAGES = 50
export const MAX_PAGE_CANVAS_AREA_PX = 12_000_000
export const MAX_PAGE_CANVAS_EDGE_PX = 3_500
export const MAX_PDFJS_IMAGE_SIZE = 16_777_216

export type RedactionColor = 'black' | 'white'
export type RedactionPresetId = 'compact' | 'standard' | 'high' | 'lossless'

export interface RedactionPreset {
  id: RedactionPresetId
  label: string
  description: string
  dpi: number
  format: 'jpeg' | 'png'
  jpegQuality: number
}

export const REDACTION_PRESETS: Record<RedactionPresetId, RedactionPreset> = {
  compact: {
    id: 'compact',
    label: '軽量 (100 DPI / JPEG)',
    description: 'ファイル容量を抑えたいメール添付・社内共有向け',
    dpi: 100,
    format: 'jpeg',
    jpegQuality: 0.8,
  },
  standard: {
    id: 'standard',
    label: '標準 (150 DPI / JPEG)',
    description: '文字の読みやすさと容量のバランスに優れた推奨設定',
    dpi: 150,
    format: 'jpeg',
    jpegQuality: 0.88,
  },
  high: {
    id: 'high',
    label: '高精細 (200 DPI / JPEG)',
    description: '小さい文字・印影をくっきり残したい契約書・申請書類向け',
    dpi: 200,
    format: 'jpeg',
    jpegQuality: 0.92,
  },
  lossless: {
    id: 'lossless',
    label: '可逆高画質 (150 DPI / PNG)',
    description: 'JPEG圧縮ノイズを出さない図表・スクリーンショット中心向け',
    dpi: 150,
    format: 'png',
    jpegQuality: 1,
  },
}

export interface RedactionRect {
  id: string
  pageNumber: number
  x: number
  y: number
  width: number
  height: number
  color: RedactionColor
  label?: string
  source?: 'manual' | 'auto-pii' | 'full-page'
}

export interface PdfMetadataEntry {
  key: string
  label: string
  valuePreview: string
}

export interface PdfPageSummary {
  pageNumber: number
  widthPt: number
  heightPt: number
  rotation: number
  annotationCount: number
}

export interface PdfStructureReport {
  pageCount: number
  byteSize: number
  pages: PdfPageSummary[]
  metadataEntries: PdfMetadataEntry[]
  hasXmpMetadata: boolean
  hasAcroForm: boolean
  hasEmbeddedFiles: boolean
  hasOutlines: boolean
  hasOptionalContent: boolean
  hasJavaScript: boolean
  hasDigitalSignature: boolean
  pageLevelRiskCount: number
  dangerousActionCount: number
  totalAnnotations: number
  /** 位置情報・機種名などの撮影情報が残る埋め込み写真（JPEG）の枚数 */
  imageMetadataCount: number
  totalRiskItems: number
}

export interface PdfTextItemBox {
  str: string
  xPt: number
  yPt: number
  widthPt: number
  heightPt: number
  /** 文字が進む向き（左上原点の単位ベクトル）。省略時は横書き [1, 0]。xPt / yPt は文字から見た左上の角 */
  direction?: [number, number]
}

export interface PiiTextCandidate {
  id: string
  category: 'email' | 'secret' | 'phone' | 'creditCard' | 'myNumber' | 'postalCode' | 'ipv4'
  categoryLabel: string
  matchedPreview: string
  rect: RedactionRect
}

export interface RasterizedPageAsset {
  pageNumber: number
  widthPt: number
  heightPt: number
  format: 'jpeg' | 'png'
  imageBytes: Uint8Array
}

export interface PdfVerificationReport {
  byteSize: number
  pageCount: number
  extractedTextCharCount: number
  metadataCount: number
  totalAnnotations: number
  hasXmpMetadata: boolean
  hasAcroForm: boolean
  hasEmbeddedFiles: boolean
  hasJavaScript: boolean
  totalRiskItems: number
  isSafe: boolean
}

const STANDARD_INFO_LABELS: Record<string, string> = {
  Title: 'タイトル (Title)',
  Author: '作成者 (Author)',
  Subject: 'サブタイトル (Subject)',
  Keywords: 'キーワード (Keywords)',
  Creator: '作成アプリケーション (Creator)',
  Producer: 'PDF変換ソフト (Producer)',
  CreationDate: '作成日時 (CreationDate)',
  ModDate: '更新日時 (ModDate)',
}

const PII_TEXT_PATTERNS: {
  category: PiiTextCandidate['category']
  categoryLabel: string
  regex: RegExp
  isValid?: (matched: string) => boolean
}[] = [
  {
    category: 'secret',
    categoryLabel: 'APIキー・トークン',
    regex:
      /(?:sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{12,}|AIza[0-9A-Za-z_-]{20,})/g,
  },
  {
    category: 'email',
    categoryLabel: 'メールアドレス',
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  },
  {
    category: 'creditCard',
    categoryLabel: 'カード番号候補',
    regex: /(?<![0-9-])(?:\d{4}[-\s]?){3}\d{4}(?![0-9-])/g,
  },
  {
    category: 'phone',
    categoryLabel: '電話番号',
    regex: /(?<![0-9-])(?:0\d{1,4}-\d{1,4}-\d{3,4}|(?:\+81|0)[789]0-?\d{4}-?\d{4})(?![0-9-])/g,
  },
  {
    // 括弧・空白区切り・+81 など、上の書き方以外の電話番号（桁数を確かめて採用する）
    category: 'phone',
    categoryLabel: '電話番号',
    regex: PHONE_PATTERN_RE,
    isValid: isValidJapanesePhone,
  },
  {
    category: 'myNumber',
    categoryLabel: 'マイナンバー候補 (12桁)',
    regex: /(?<![0-9-])\d{4}[-\s]?\d{4}[-\s]?\d{4}(?![0-9-])/g,
  },
  {
    category: 'postalCode',
    categoryLabel: '郵便番号',
    regex: /(?<![0-9-])〒?\s?\d{3}-\d{4}(?![0-9-])/g,
  },
  {
    category: 'ipv4',
    categoryLabel: 'IPv4アドレス',
    regex:
      /(?<![0-9.])(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)(?![0-9.])/g,
  },
]

export function validatePdfUploadSize(
  bytes: number
): { ok: true; warning?: string } | { ok: false; error: string } {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { ok: false, error: '空のファイルは読み込めません。' }
  }
  if (bytes > MAX_PDF_FILE_BYTES) {
    return {
      ok: false,
      error: `ファイルサイズが上限（${formatPdfBytes(MAX_PDF_FILE_BYTES)}）を超えています。分割してから再度お試しください。`,
    }
  }
  if (bytes > WARN_PDF_FILE_BYTES) {
    return {
      ok: true,
      warning: `大容量PDF（${formatPdfBytes(bytes)}）のため、書き出しに時間がかかる場合があります。`,
    }
  }
  return { ok: true }
}

export function formatPdfBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

export function normalizeRectCoords(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number; width: number; height: number } {
  const left = clampUnit(Math.min(x1, x2))
  const right = clampUnit(Math.max(x1, x2))
  const top = clampUnit(Math.min(y1, y2))
  const bottom = clampUnit(Math.max(y1, y2))
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  }
}

/**
 * アンチエイリアスや端数丸めによる文字滲み・隙間漏れを防ぐため、
 * 正規化座標を外側へ marginPx ピクセル拡張して整数ピクセル境界へ丸める。
 */
export function expandRectToSafePixelBounds(
  rect: Pick<RedactionRect, 'x' | 'y' | 'width' | 'height'>,
  canvasWidth: number,
  canvasHeight: number,
  marginPx = 2
): { x: number; y: number; width: number; height: number } {
  const safeMargin = Math.max(0, Math.round(marginPx))
  const left = Math.max(0, Math.floor(clampUnit(rect.x) * canvasWidth) - safeMargin)
  const top = Math.max(0, Math.floor(clampUnit(rect.y) * canvasHeight) - safeMargin)
  const right = Math.min(
    canvasWidth,
    Math.ceil((clampUnit(rect.x) + clampUnit(rect.width)) * canvasWidth) + safeMargin
  )
  const bottom = Math.min(
    canvasHeight,
    Math.ceil((clampUnit(rect.y) + clampUnit(rect.height)) * canvasHeight) + safeMargin
  )
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  }
}

/**
 * 1ページあたりの総ピクセル面積と長辺上限を守って安全な描画スケールを算出する。
 */
export function computeSafeRenderViewport(
  widthPt: number,
  heightPt: number,
  targetDpi: number
): { scale: number; pixelWidth: number; pixelHeight: number; clamped: boolean } {
  const safeW = Math.max(1, widthPt)
  const safeH = Math.max(1, heightPt)
  const requestedScale = Math.max(0.5, targetDpi / 72)

  let scale = requestedScale
  let clamped = false

  const maxDimScale = MAX_PAGE_CANVAS_EDGE_PX / Math.max(safeW, safeH)
  if (scale > maxDimScale) {
    scale = maxDimScale
    clamped = true
  }

  const areaAtScale = safeW * scale * (safeH * scale)
  if (areaAtScale > MAX_PAGE_CANVAS_AREA_PX) {
    const areaScale = Math.sqrt(MAX_PAGE_CANVAS_AREA_PX / (safeW * safeH))
    if (areaScale < scale) {
      scale = areaScale
      clamped = true
    }
  }

  const pixelWidth = Math.max(1, Math.round(safeW * scale))
  const pixelHeight = Math.max(1, Math.round(safeH * scale))

  return {
    scale,
    pixelWidth,
    pixelHeight,
    clamped,
  }
}

export function buildRedactedFilename(
  originalName: string,
  anonymize: boolean
): string {
  if (anonymize) {
    return 'redacted-document.pdf'
  }
  const baseOnly = (originalName || 'document')
    .split(/[/\\]/)
    .pop()!
    .replace(/\.pdf$/i, '')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  const safeBase = baseOnly || 'document'
  return `${safeBase.slice(0, 80)}-redacted.pdf`
}

function previewMetadataValue(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim()
  if (!compact) return ''
  return compact.length > 60 ? `${compact.slice(0, 57)}...` : compact
}

function decodePdfTextValue(val: unknown): string {
  if (val instanceof PDFString || val instanceof PDFHexString) {
    return val.decodeText()
  }
  if (typeof val === 'string') return val
  return String(val ?? '')
}

const DANGEROUS_ACTION_NAMES = new Set([
  'JavaScript',
  'URI',
  'Launch',
  'SubmitForm',
  'ImportData',
  'GoToR',
])

function inspectActionDictForRisks(
  actionObj: unknown,
  context: PDFDocument['context'],
  visited = new Set<unknown>()
): { dangerousActions: number; hasJs: boolean } {
  const resolved = context.lookup(actionObj as never)
  if (!(resolved instanceof PDFDict) || visited.has(resolved)) {
    return { dangerousActions: 0, hasJs: false }
  }
  visited.add(resolved)

  let dangerousActions = 0
  let hasJs = false
  const sVal = resolved.lookup(PDFName.of('S'))
  if (sVal instanceof PDFName) {
    const actionType = sVal.decodeText()
    if (DANGEROUS_ACTION_NAMES.has(actionType)) {
      dangerousActions += 1
      if (actionType === 'JavaScript') hasJs = true
    }
  }
  if (resolved.has(PDFName.of('JS'))) {
    if (dangerousActions === 0) dangerousActions += 1
    hasJs = true
  }

  const nextVal = resolved.get(PDFName.of('Next'))
  if (nextVal) {
    const nextResolved = context.lookup(nextVal)
    if (nextResolved instanceof PDFArray) {
      for (let i = 0; i < nextResolved.size(); i++) {
        const sub = inspectActionDictForRisks(nextResolved.get(i), context, visited)
        dangerousActions += sub.dangerousActions
        if (sub.hasJs) hasJs = true
      }
    } else {
      const sub = inspectActionDictForRisks(nextResolved, context, visited)
      dangerousActions += sub.dangerousActions
      if (sub.hasJs) hasJs = true
    }
  }

  return { dangerousActions, hasJs }
}

export async function inspectPdfStructure(
  bytes: Uint8Array,
  options: { maxPages?: number } = {}
): Promise<PdfStructureReport> {
  if (bytes.byteLength < 5) {
    throw new Error('有効なPDFファイルではありません（ファイルサイズが小さすぎます）。')
  }

  const maxPages = options.maxPages ?? MAX_PDF_PAGES
  let pdfDoc: PDFDocument
  let pages: ReturnType<PDFDocument['getPages']>
  try {
    pdfDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: false,
      updateMetadata: false,
    })
    pages = pdfDoc.getPages()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/encrypt/i.test(msg)) {
      throw new Error(
        'パスワードで保護（暗号化）されたPDFはそのまま処理できません。事前に保護を解除したPDFをご使用ください。'
      )
    }
    throw new Error(
      `PDFの解析に失敗しました。ファイルが破損しているか非対応形式の可能性があります（${msg}）。`
    )
  }

  if (pages.length > maxPages) {
    throw new Error(
      `ページ数が上限（${maxPages}ページ）を超えています（現在 ${pages.length}ページ）。分割してからお試しください。`
    )
  }

  let pageLevelRiskCount = 0
  let dangerousActionCount = 0
  let pageHasJavaScript = false
  let hasDigitalSignature = false
  let pageHasEmbeddedFiles = false

  const pageSummaries: PdfPageSummary[] = pages.map((page, index) => {
    const size = page.getSize()
    const rotation = page.getRotation().angle
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)

    for (const keyName of ['AA', 'Metadata', 'PieceInfo', 'Thumb']) {
      if (page.node.has(PDFName.of(keyName))) {
        pageLevelRiskCount += 1
      }
    }

    const aaDict = page.node.lookupMaybe(PDFName.of('AA'), PDFDict)
    if (aaDict) {
      for (const [, val] of aaDict.entries()) {
        const res = inspectActionDictForRisks(val, pdfDoc.context)
        dangerousActionCount += res.dangerousActions
        if (res.hasJs) pageHasJavaScript = true
      }
    }

    const resources = page.node.lookupMaybe(PDFName.of('Resources'), PDFDict)
    const xObjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict)
    if (xObjects) {
      for (const [, refOrObj] of xObjects.entries()) {
        const resolved = pdfDoc.context.lookup(refOrObj)
        const dict =
          resolved instanceof PDFStream
            ? resolved.dict
            : resolved instanceof PDFDict
              ? resolved
              : null
        if (!dict) continue
        if (dict.has(PDFName.of('Metadata'))) pageLevelRiskCount += 1
        if (dict.has(PDFName.of('PieceInfo'))) pageLevelRiskCount += 1
      }
    }

    if (annots) {
      for (let i = 0; i < annots.size(); i++) {
        const annot = pdfDoc.context.lookup(annots.get(i))
        if (!(annot instanceof PDFDict)) continue

        const subtype = annot.lookup(PDFName.of('Subtype'))
        if (subtype instanceof PDFName) {
          const st = subtype.decodeText()
          if (st === 'FileAttachment') pageHasEmbeddedFiles = true
          if (st === 'Widget') {
            const ft = annot.lookup(PDFName.of('FT'))
            if (ft instanceof PDFName && ft.decodeText() === 'Sig') {
              hasDigitalSignature = true
            }
            const vObj = annot.lookupMaybe(PDFName.of('V'), PDFDict)
            if (vObj && vObj.has(PDFName.of('ByteRange'))) {
              hasDigitalSignature = true
            }
          }
        }

        const actionVal = annot.get(PDFName.of('A'))
        if (actionVal) {
          const res = inspectActionDictForRisks(actionVal, pdfDoc.context)
          dangerousActionCount += res.dangerousActions
          if (res.hasJs) pageHasJavaScript = true
        }

        const annotAa = annot.lookupMaybe(PDFName.of('AA'), PDFDict)
        if (annotAa) {
          for (const [, val] of annotAa.entries()) {
            const res = inspectActionDictForRisks(val, pdfDoc.context)
            dangerousActionCount += res.dangerousActions
            if (res.hasJs) pageHasJavaScript = true
          }
        }
      }
    }

    return {
      pageNumber: index + 1,
      widthPt: size.width,
      heightPt: size.height,
      rotation,
      annotationCount: annots ? annots.size() : 0,
    }
  })

  const metadataEntries: PdfMetadataEntry[] = []
  const seenKeys = new Set<string>()

  const pushMeta = (key: string, value: string | undefined) => {
    const trimmed = (value || '').trim()
    if (!trimmed || seenKeys.has(key)) return
    seenKeys.add(key)
    metadataEntries.push({
      key,
      label: STANDARD_INFO_LABELS[key] || `カスタム項目 (${key})`,
      valuePreview: previewMetadataValue(trimmed),
    })
  }

  pushMeta('Title', pdfDoc.getTitle())
  pushMeta('Author', pdfDoc.getAuthor())
  pushMeta('Subject', pdfDoc.getSubject())
  pushMeta('Keywords', pdfDoc.getKeywords())
  pushMeta('Creator', pdfDoc.getCreator())
  pushMeta('Producer', pdfDoc.getProducer())
  const cDate = pdfDoc.getCreationDate()
  if (cDate && !Number.isNaN(cDate.getTime())) {
    pushMeta('CreationDate', cDate.toISOString())
  }
  const mDate = pdfDoc.getModificationDate()
  if (mDate && !Number.isNaN(mDate.getTime())) {
    pushMeta('ModDate', mDate.toISOString())
  }

  // trailerInfo.Info 上のカスタムメタデータや独自キーも漏れなく捕捉
  const infoRef = pdfDoc.context.trailerInfo.Info
  if (infoRef) {
    const infoDict = pdfDoc.context.lookupMaybe(infoRef, PDFDict)
    if (infoDict) {
      for (const [nameKey, val] of infoDict.entries()) {
        const keyStr = nameKey.decodeText()
        if (seenKeys.has(keyStr)) continue
        const decoded = decodePdfTextValue(pdfDoc.context.lookup(val))
        if (decoded.trim()) {
          pushMeta(keyStr, decoded)
        }
      }
    }
  }

  const hasXmpMetadata = pdfDoc.catalog.has(PDFName.of('Metadata'))
  const hasAcroForm = pdfDoc.catalog.has(PDFName.of('AcroForm'))
  const hasOutlines = pdfDoc.catalog.has(PDFName.of('Outlines'))
  const hasOptionalContent = pdfDoc.catalog.has(PDFName.of('OCProperties'))

  const acroFormDict = pdfDoc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  if (acroFormDict) {
    const sigFlags = acroFormDict.get(PDFName.of('SigFlags'))
    if (sigFlags) hasDigitalSignature = true
    const fields = acroFormDict.lookupMaybe(PDFName.of('Fields'), PDFArray)
    if (fields) {
      for (let i = 0; i < fields.size(); i++) {
        const field = pdfDoc.context.lookup(fields.get(i))
        if (field instanceof PDFDict) {
          const ft = field.lookup(PDFName.of('FT'))
          if (ft instanceof PDFName && ft.decodeText() === 'Sig') {
            hasDigitalSignature = true
          }
        }
      }
    }
  }

  const namesDict = pdfDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  const hasEmbeddedFiles = Boolean(
    pageHasEmbeddedFiles || (namesDict && namesDict.has(PDFName.of('EmbeddedFiles')))
  )
  const hasJavaScript = Boolean(
    pageHasJavaScript ||
      (namesDict && namesDict.has(PDFName.of('JavaScript'))) ||
      pdfDoc.catalog.has(PDFName.of('OpenAction')) ||
      pdfDoc.catalog.has(PDFName.of('AA'))
  )

  const totalAnnotations = pageSummaries.reduce(
    (sum, p) => sum + p.annotationCount,
    0
  )

  const imageMetadataCount = countImagesWithMetadata(pdfDoc)

  const totalRiskItems =
    metadataEntries.length +
    imageMetadataCount +
    totalAnnotations +
    pageLevelRiskCount +
    dangerousActionCount +
    (hasXmpMetadata ? 1 : 0) +
    (hasAcroForm ? 1 : 0) +
    (hasEmbeddedFiles ? 1 : 0) +
    (hasOptionalContent ? 1 : 0) +
    (hasJavaScript ? 1 : 0)

  return {
    pageCount: pages.length,
    byteSize: bytes.byteLength,
    pages: pageSummaries,
    metadataEntries,
    hasXmpMetadata,
    hasAcroForm,
    hasEmbeddedFiles,
    hasOutlines,
    hasOptionalContent,
    hasJavaScript,
    hasDigitalSignature,
    pageLevelRiskCount,
    dangerousActionCount,
    totalAnnotations,
    imageMetadataCount,
    totalRiskItems,
  }
}

function maskCandidatePreview(raw: string): string {
  const compact = raw.trim()
  if (compact.length <= 6) return '••••••'
  return `${compact.slice(0, 3)}•••${compact.slice(-2)}`
}

/** 全角は半角の2倍の幅として数える（枠の位置を文字数ではなく見た目の幅から求めるため） */
function textWidthUnits(text: string): number {
  let units = 0
  for (const ch of text) {
    units += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF01-\uFF60\uFFE0-\uFFE6]/.test(ch) || ch.length > 1 ? 2 : 1
  }
  return units
}

interface JoinedTextLine {
  text: string
  parts: { item: PdfTextItemBox; start: number }[]
}

/**
 * 途中で太字や書体が変わると、1つの番号でもPDFの中では別々の文字列に分かれる。
 * 同じ行ですき間なく続く文字列をつないでから探せるようにする。
 */
function joinAdjacentTextItems(items: PdfTextItemBox[]): JoinedTextLine[] {
  const lines: JoinedTextLine[] = []
  let prev: PdfTextItemBox | null = null

  for (const item of items) {
    if (!item.str || item.widthPt <= 0 || item.heightPt <= 0) continue
    const [dx, dy] = item.direction ?? [1, 0]
    const line = lines[lines.length - 1]
    let continues = false
    if (prev && line) {
      const [pdx, pdy] = prev.direction ?? [1, 0]
      const relX = item.xPt - prev.xPt
      const relY = item.yPt - prev.yPt
      const gap = relX * pdx + relY * pdy - prev.widthPt
      const shift = -relX * pdy + relY * pdx
      const limit = Math.min(prev.heightPt, item.heightPt) * 0.25
      continues =
        Math.abs(pdx - dx) < 0.01 &&
        Math.abs(pdy - dy) < 0.01 &&
        Math.abs(gap) <= limit &&
        Math.abs(shift) <= limit
    }
    if (continues) {
      line.parts.push({ item, start: line.text.length })
      line.text += item.str
    } else {
      lines.push({ text: item.str, parts: [{ item, start: 0 }] })
    }
    prev = item
  }
  return lines
}

/** 行の start〜end 文字目を囲む範囲（pt・左上原点）。向きのある文字にも対応する */
function measureTextSpan(line: JoinedTextLine, start: number, end: number) {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity

  for (const { item, start: partStart } of line.parts) {
    const from = Math.max(0, start - partStart)
    const to = Math.min(item.str.length, end - partStart)
    if (from >= to) continue
    const total = Math.max(1, textWidthUnits(item.str))
    const a = (item.widthPt * textWidthUnits(item.str.slice(0, from))) / total
    const b = (item.widthPt * textWidthUnits(item.str.slice(0, to))) / total
    const [dx, dy] = item.direction ?? [1, 0]
    for (const along of [a, b]) {
      for (const across of [0, item.heightPt]) {
        const x = item.xPt + dx * along - dy * across
        const y = item.yPt + dy * along + dx * across
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
    }
  }
  return { left, top, right, bottom }
}

export function detectPiiCandidatesFromTextItems(
  items: PdfTextItemBox[],
  pageNumber: number,
  pageWidthPt: number,
  pageHeightPt: number,
  color: RedactionColor = 'black'
): PiiTextCandidate[] {
  if (pageWidthPt <= 0 || pageHeightPt <= 0) return []
  const candidates: PiiTextCandidate[] = []
  let seq = 1

  for (const line of joinAdjacentTextItems(items)) {
    if (line.text.trim().length < 4) continue
    // 1文字→1文字の置き換えなので、見つけた位置は元の文字列とずれない
    const text = toHalfWidthDigitText(line.text)
    const occupiedRanges: [number, number][] = []

    for (const pattern of PII_TEXT_PATTERNS) {
      pattern.regex.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = pattern.regex.exec(text)) !== null) {
        if (pattern.isValid && !pattern.isValid(match[0])) continue
        const start = match.index
        const end = start + match[0].length
        const overlaps = occupiedRanges.some(
          ([s, e]) => start < e && end > s
        )
        if (overlaps) continue
        occupiedRanges.push([start, end])

        const span = measureTextSpan(line, start, end)
        // 書体ごとの字幅の差で端の文字がはみ出さないよう、少し外側まで囲む
        const padX = 0.006
        const padY = 0.003
        const norm = normalizeRectCoords(
          span.left / pageWidthPt - padX,
          span.top / pageHeightPt - padY,
          span.right / pageWidthPt + padX,
          span.bottom / pageHeightPt + padY
        )

        if (norm.width <= 0 || norm.height <= 0) continue

        candidates.push({
          id: `pii-p${pageNumber}-${seq++}`,
          category: pattern.category,
          categoryLabel: pattern.categoryLabel,
          matchedPreview: maskCandidatePreview(match[0]),
          rect: {
            id: `rect-auto-p${pageNumber}-${seq}`,
            pageNumber,
            x: norm.x,
            y: norm.y,
            width: norm.width,
            height: norm.height,
            color,
            label: pattern.categoryLabel,
            source: 'auto-pii',
          },
        })
      }
    }
  }

  return candidates
}

/**
 * ラスタライズ済みページ画像配列から、メタデータ・テキスト・注釈・JSを一切含まない
 * 新規PDFドキュメントを構築して出力する。
 */
export async function buildRedactedPdfFromImages(
  pages: RasterizedPageAsset[]
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('出力対象のページが1ページも選択されていません。')
  }

  const outDoc = await PDFDocument.create({ updateMetadata: false })

  // pdf-lib が内部生成する可能性のある /Info 辞書・XMP参照を確実に除去
  if (outDoc.context.trailerInfo.Info) {
    delete outDoc.context.trailerInfo.Info
  }
  if (outDoc.catalog.has(PDFName.of('Metadata'))) {
    outDoc.catalog.delete(PDFName.of('Metadata'))
  }

  for (const pageAsset of pages) {
    const embedded =
      pageAsset.format === 'png'
        ? await outDoc.embedPng(pageAsset.imageBytes)
        : await outDoc.embedJpg(pageAsset.imageBytes)

    const page = outDoc.addPage([
      Math.max(1, pageAsset.widthPt),
      Math.max(1, pageAsset.heightPt),
    ])
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: Math.max(1, pageAsset.widthPt),
      height: Math.max(1, pageAsset.heightPt),
    })
  }

  // save前にもInfo辞書が生成されていないことを二重確認
  if (outDoc.context.trailerInfo.Info) {
    delete outDoc.context.trailerInfo.Info
  }

  return outDoc.save({
    useObjectStreams: false,
    updateFieldAppearances: false,
  })
}

export async function verifyRedactedPdfOutput(
  outputBytes: Uint8Array,
  extractedTextCharCount: number
): Promise<PdfVerificationReport> {
  const structure = await inspectPdfStructure(outputBytes)
  const metadataCount = structure.metadataEntries.length
  const isSafe =
    extractedTextCharCount === 0 &&
    metadataCount === 0 &&
    structure.totalRiskItems === 0

  return {
    byteSize: structure.byteSize,
    pageCount: structure.pageCount,
    extractedTextCharCount,
    metadataCount,
    totalAnnotations: structure.totalAnnotations,
    hasXmpMetadata: structure.hasXmpMetadata,
    hasAcroForm: structure.hasAcroForm,
    hasEmbeddedFiles: structure.hasEmbeddedFiles,
    hasJavaScript: structure.hasJavaScript,
    totalRiskItems: structure.totalRiskItems,
    isSafe,
  }
}
