import { describe, expect, it } from 'vitest'
import {
  buildCleanedFilename,
  calculateSavedBytesPercent,
  inspectImageMetadata,
} from '../image-exif'

describe('image-exif', () => {
  // 機種名（IFD0）と GPS の入れ物（オフセット38）を持つ JPEG を作る
  const jpegWithGps = (gpsIfd: number[], gpsOffset = 38) => {
    const tiff = [
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, // TIFF II* offset 8
      0x02, 0x00, // 2 IFD entries
      0x0f, 0x01, 0x02, 0x00, 0x04, 0x00, 0x00, 0x00, 0x54, 0x45, 0x53, 0x00, // Make
      0x25, 0x88, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00, gpsOffset & 0xff, gpsOffset >> 8, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00,
      ...gpsIfd,
    ]
    return new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, tiff.length + 8,
      0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
      ...tiff,
      0xff, 0xd9,
      ...new Array(64).fill(0), // 入れ物の外は、読めても中身として扱わない
    ])
  }
  const entry = (tag: number) => [tag & 0xff, tag >> 8, 5, 0, 3, 0, 0, 0, 0, 0, 0, 0]

  it.each([
    ['緯度', 0x0002],
    ['経度', 0x0004],
  ])('GPS の入れ物に%sがあれば、位置情報ありとする', (_name, tag) => {
    const report = inspectImageMetadata(jpegWithGps([2, 0, ...entry(0x0000), ...entry(tag)]))
    expect(report).toMatchObject({ hasExif: true, hasGpsTag: true, gpsUnreadable: false, riskLevel: 'high' })
    expect(report.detectedTags).toContain('JPEG EXIF (APP1)')
    expect(report.detectedTags).toContain('GPS位置情報IFD (0x8825)')
  })

  it.each([
    ['空', [0, 0]],
    ['版番号と詰め物だけ', [2, 0, ...entry(0x0000), ...entry(0xea1c)]],
  ])('GPS の入れ物が%sなら、位置情報なしとし、ほかの情報は検出する (#176)', (_name, ifd) => {
    const report = inspectImageMetadata(jpegWithGps(ifd))
    expect(report).toMatchObject({ hasGpsTag: false, gpsUnreadable: false, riskLevel: 'medium' })
    expect(report.detectedTags).toEqual(['JPEG EXIF (APP1)', 'メーカー名 (Make)'])
  })

  it('緯度・経度が無くても、地名などの付随情報が残っていれば知らせる', () => {
    const report = inspectImageMetadata(jpegWithGps([1, 0, ...entry(0x001c)]))
    expect(report.hasGpsTag).toBe(false)
    expect(report.detectedTags).toContain('GPSの付随情報（緯度・経度なし）')
  })

  it.each([
    ['位置が範囲外', [0, 0], 9999],
    ['位置が0', [0, 0], 0],
    ['件数が実際より多い', [9, 0, ...entry(0x0001)], 38],
  ])('GPS の入れ物の%sなら、「なし」と言い切らない', (_name, ifd, offset) => {
    const report = inspectImageMetadata(jpegWithGps(ifd, offset))
    expect(report).toMatchObject({ hasGpsTag: false, gpsUnreadable: true, riskLevel: 'high' })
  })

  it('detects PNG tEXt and eXIf chunks and treats clean PNG as safe', () => {
    const pngWithText = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x04, // len 4
      0x74, 0x45, 0x58, 0x74, // "tEXt"
      0x41, 0x42, 0x00, 0x43, // payload
      0x00, 0x00, 0x00, 0x00, // CRC
      0x00, 0x00, 0x00, 0x00,
      0x49, 0x45, 0x4e, 0x44, // "IEND"
      0x00, 0x00, 0x00, 0x00,
    ])
    const reportDirty = inspectImageMetadata(pngWithText)
    expect(reportDirty.format).toBe('PNG')
    expect(reportDirty.hasPngTextChunks).toBe(true)
    expect(reportDirty.riskLevel).toBe('medium')

    const cleanPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x00,
      0x49, 0x45, 0x4e, 0x44,
      0x00, 0x00, 0x00, 0x00,
    ])
    const reportClean = inspectImageMetadata(cleanPng)
    expect(reportClean.format).toBe('PNG')
    expect(reportClean.riskLevel).toBe('clean')
    expect(reportClean.detectedTags).toEqual([])
  })

  it('builds cleaned filenames and computes byte reduction percent', () => {
    expect(buildCleanedFilename('DSC_0123.JPG', 'image/webp')).toBe(
      'DSC_0123-clean.webp'
    )
    expect(buildCleanedFilename('shot.png', 'image/jpeg')).toBe('shot-clean.jpg')
    expect(calculateSavedBytesPercent(1000, 250)).toBe(75)
  })
})
