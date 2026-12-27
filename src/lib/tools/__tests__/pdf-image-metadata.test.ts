import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { deflateSync } from 'node:zlib'
import { inspectImageMetadata } from '../image-exif'
import {
  countImagesWithMetadata,
  stripEmbeddedImageMetadata,
  stripJpegMetadata,
} from '../pdf-image-metadata'
import { buildOrganizedOutput, inspectOrganizerSourcePdf } from '../pdf-organizer'

// 架空の撮影情報（東京駅・TEST-CAMERA-01）を入れた、AI が作った実験用の画像
const PHOTO = new Uint8Array(
  fs.readFileSync(path.resolve('docs/experiments/photo-location/test-photo.jpg'))
)
const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(text)
const concat = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts))

async function photoPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const image = await doc.embedJpg(PHOTO)
  doc.addPage([600, 450]).drawImage(image, { x: 0, y: 0, width: 600, height: 450 })
  return doc.save()
}

describe('PDF内の写真の撮影情報 (L-39)', () => {
  it('撮影情報だけを外し、画像のデータは1バイトも変えない', () => {
    expect(inspectImageMetadata(PHOTO).hasGpsTag).toBe(true)
    const result = stripJpegMetadata(PHOTO)!
    expect(result.removed).toBeGreaterThan(0)
    expect(inspectImageMetadata(result.bytes).riskLevel).toBe('clean')
    // 量子化表（DQT）以降が画像の本体
    const body = (b: Uint8Array) => Buffer.from(b).subarray(Buffer.from(b).indexOf('ffdb', 'hex'))
    expect(body(result.bytes).equals(body(PHOTO))).toBe(true)
    expect(stripJpegMetadata(result.bytes)?.removed).toBe(0)
  })

  it('色の情報（ICC・Adobe）は残し、複数回に分かれた画像データも読める', () => {
    const segment = (marker: number, body: string) =>
      concat(new Uint8Array([0xff, marker, 0, body.length + 2]), Buffer.from(body, 'latin1'))
    const scan = concat(segment(0xda, 'scan'), new Uint8Array([1, 0xff, 0x00, 2, 0xff, 0xd0, 3]))
    const [soi, eoi] = [new Uint8Array([0xff, 0xd8]), new Uint8Array([0xff, 0xd9])]
    const color = [segment(0xe2, 'ICC_PROFILE'), segment(0xee, 'Adobe')]
    const body = [scan, segment(0xc4, 'table'), scan, eoi]
    const result = stripJpegMetadata(
      concat(soi, segment(0xe1, 'Exif\0\0x'), ...color, segment(0xfe, 'memo'), ...body)
    )
    expect(result).toEqual({ bytes: concat(soi, ...color, ...body), removed: 2 })
  })

  it('終端の後ろに連結された2枚目の写真も外す', () => {
    const clean = stripJpegMetadata(PHOTO)!.bytes
    const result = stripJpegMetadata(concat(clean, PHOTO))!
    expect(result.removed).toBe(1)
    expect(result.bytes).toEqual(clean)
  })

  it('途中で壊れた写真は変更せず、Exif があれば残存として数える', async () => {
    const broken = PHOTO.slice(0, PHOTO.length - 2)
    expect(stripJpegMetadata(broken)).toBeNull()
    const doc = await PDFDocument.create()
    doc.context.register(
      PDFRawStream.of(doc.context.obj({ Subtype: 'Image', Filter: 'DCTDecode' }), broken)
    )
    expect(stripEmbeddedImageMetadata(doc)).toBe(0)
    expect(countImagesWithMetadata(doc)).toBe(1)
  })

  it('二重に圧縮された写真からも外す', async () => {
    const doc = await PDFDocument.create()
    const ref = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({ Subtype: 'Image', Filter: ['FlateDecode', 'DCTDecode'] }),
        new Uint8Array(deflateSync(PHOTO))
      )
    )
    expect(countImagesWithMetadata(doc)).toBe(1)
    expect(stripEmbeddedImageMetadata(doc)).toBe(1)
    expect(countImagesWithMetadata(doc)).toBe(0)
    const stream = doc.context.lookup(ref) as PDFRawStream
    expect(stream.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'))
  })

  it.each([false, true])('PDF整理の出力に位置情報が残らない（A4統一: %s）', async (a4) => {
    const { source, pages } = await inspectOrganizerSourcePdf(await photoPdf(), 'photo.pdf', 'a')
    expect(source.structure.imageMetadataCount).toBe(1)
    const build = (strip: boolean) =>
      buildOrganizedOutput({
        sources: [source],
        items: pages,
        mode: 'merge',
        stripMetadataAndRisks: strip,
        normalizeToA4Portrait: a4,
        anonymizeFilename: true,
      })
    const [cleaned] = (await build(true)).artifacts
    expect(has(cleaned.bytes, 'TEST-CAMERA-01')).toBe(false)
    expect(has(cleaned.bytes, 'Exif\0\0')).toBe(false)
    expect(cleaned.verification.totalRiskItems).toBe(0)

    const [kept] = (await build(false)).artifacts
    expect(has(kept.bytes, 'TEST-CAMERA-01')).toBe(true)
    expect(kept.verification.imageMetadataCount).toBe(1)
  })
})
