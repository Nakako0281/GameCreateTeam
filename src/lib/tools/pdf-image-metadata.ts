import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  type PDFObject,
  type PDFRef,
  decodePDFRawStream,
} from 'pdf-lib'

/**
 * PDF に埋め込まれた JPEG 写真の撮影情報（位置情報・機種名・日時など）を扱う（L-39）。
 *
 * ブラウザの「PDFに保存」などは元の JPEG をそのまま PDF に入れるため、
 * PDF 側のメタデータを消しても写真の中の Exif は残る。画素は再圧縮せず、撮影情報の区画だけを外す。
 */

/** APP1=Exif/XMP、APP13=IPTC、COM=コメント。APP2(ICC)・APP14(Adobe) は色の再現に必要なので残す */
const METADATA_MARKERS = new Set([0xe1, 0xed, 0xfe])

export interface JpegStripResult {
  bytes: Uint8Array
  /** 外した区画の数（末尾に連結された別データは1と数える） */
  removed: number
}

/** 圧縮データの終わり（次の本物のマーカーの位置）を返す */
function skipEntropyData(bytes: Uint8Array, start: number): number {
  let i = start
  while (i + 1 < bytes.length) {
    if (bytes[i] === 0xff) {
      const next = bytes[i + 1]
      if (next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return i
    }
    i += 1
  }
  return bytes.length
}

/** 構造を最後まで読めない JPEG は null（壊さないため変更しない） */
export function stripJpegMetadata(bytes: Uint8Array): JpegStripResult | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  const kept: Uint8Array[] = [bytes.subarray(0, 2)]
  let removed = 0
  let pos = 2

  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) return null
    const marker = bytes[pos + 1]
    if (marker === 0xff) {
      pos += 1
      continue
    }
    if (marker === 0xd9) {
      kept.push(bytes.subarray(pos, pos + 2))
      // 終端の後ろに別の写真（独自の Exif 付き）や動画が連結されていることがある
      if (bytes.subarray(pos + 2).some((b) => b !== 0x00 && b !== 0x0a && b !== 0x0d)) removed += 1
      const total = kept.reduce((sum, part) => sum + part.length, 0)
      const out = new Uint8Array(total)
      let offset = 0
      for (const part of kept) {
        out.set(part, offset)
        offset += part.length
      }
      return { bytes: out, removed }
    }
    if (pos + 4 > bytes.length) return null
    const length = (bytes[pos + 2] << 8) | bytes[pos + 3]
    let end = pos + 2 + length
    if (length < 2 || end > bytes.length) return null
    if (marker === 0xda) end = skipEntropyData(bytes, end)
    if (METADATA_MARKERS.has(marker)) removed += 1
    else kept.push(bytes.subarray(pos, end))
    pos = end
  }
  return null
}

function filterNames(stream: PDFRawStream): string[] {
  const filter = stream.dict.lookup(PDFName.of('Filter'))
  if (filter instanceof PDFName) return [filter.decodeText()]
  if (filter instanceof PDFArray) {
    return filter.asArray().map((f) => (f instanceof PDFName ? f.decodeText() : ''))
  }
  return []
}

/** JPEG として格納された画像の中身を返す。二重に圧縮されたものは外側だけ解く */
function readEmbeddedJpeg(stream: PDFRawStream): Uint8Array | null {
  const filters = filterNames(stream)
  if (!['DCTDecode', 'DCT'].includes(filters[filters.length - 1] ?? '')) return null
  if (filters.length === 1) return stream.contents
  try {
    const dict = stream.dict.clone()
    dict.set(PDFName.of('Filter'), dict.context.obj(filters.slice(0, -1)))
    dict.delete(PDFName.of('DecodeParms'))
    return decodePDFRawStream(PDFRawStream.of(dict, stream.contents)).decode()
  } catch {
    return null
  }
}

function* embeddedJpegs(
  doc: PDFDocument
): Generator<{ ref: PDFRef; stream: PDFRawStream; jpeg: Uint8Array }> {
  const objects: [PDFRef, PDFObject][] = doc.context.enumerateIndirectObjects()
  for (const [ref, object] of objects) {
    if (!(object instanceof PDFRawStream)) continue
    const jpeg = readEmbeddedJpeg(object)
    if (jpeg) yield { ref, stream: object, jpeg }
  }
}

function containsExifHeader(bytes: Uint8Array): boolean {
  const header = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] // "Exif" + NUL 2つ
  for (let i = bytes.indexOf(0x45); i !== -1; i = bytes.indexOf(0x45, i + 1)) {
    if (header.every((b, k) => bytes[i + k] === b)) return true
  }
  return false
}

/** 撮影情報などが残っている埋め込み写真の枚数。構造を読めない JPEG も、Exif の印があれば数える */
export function countImagesWithMetadata(doc: PDFDocument): number {
  let count = 0
  for (const { jpeg } of embeddedJpegs(doc)) {
    const result = stripJpegMetadata(jpeg)
    if (result ? result.removed > 0 : containsExifHeader(jpeg)) count += 1
  }
  return count
}

/** 埋め込み写真から撮影情報を外し、処理した枚数を返す */
export function stripEmbeddedImageMetadata(doc: PDFDocument): number {
  let count = 0
  for (const { ref, stream, jpeg } of embeddedJpegs(doc)) {
    const result = stripJpegMetadata(jpeg)
    if (!result || result.removed === 0) continue
    const dict = stream.dict.clone()
    dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'))
    dict.delete(PDFName.of('DecodeParms'))
    doc.context.assign(ref, PDFRawStream.of(dict, result.bytes))
    count += 1
  }
  return count
}
