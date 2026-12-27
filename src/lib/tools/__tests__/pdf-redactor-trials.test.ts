import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { detectPiiCandidatesFromTextItems, type PdfTextItemBox } from '../pdf-redactor'
import {
  CANDIDATE_TRIALS,
  REDACTION_METHOD_TRIALS,
  REDACTION_TRIAL_TEXT,
  buildCandidateTrialRows,
} from '../pdf-redactor-trials'

async function extractText(
  draw: (page: PDFPage, font: PDFFont, doc: PDFDocument) => void
): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  draw(doc.addPage([595, 842]), font, doc)
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({ data: await doc.save(), useWasm: false })
  const pdf = await task.promise
  const content = await (await pdf.getPage(1)).getTextContent()
  await task.destroy()
  return content.items.map((it) => ('str' in it ? it.str : '')).join('')
}

const box = (str: string, over: Partial<PdfTextItemBox> = {}): PdfTextItemBox => ({
  str,
  xPt: 50,
  yPt: 100,
  widthPt: 200,
  heightPt: 14,
  ...over,
})
const detect = (...items: PdfTextItemBox[]) =>
  detectPiiCandidatesFromTextItems(items, 1, 595, 842)

describe('PDF墨消し: ページに載せた「実際に試した結果」', () => {
  const at = { x: 50, y: 700, size: 12 }
  const cover = { x: 45, y: 695, width: 140, height: 18 }

  it.each([
    [
      'black-shape',
      (page: PDFPage, font: PDFFont) => {
        page.drawText(REDACTION_TRIAL_TEXT, { ...at, font })
        page.drawRectangle({ ...cover, color: rgb(0, 0, 0) })
      },
    ],
    [
      'black-annotation',
      (page: PDFPage, font: PDFFont, doc: PDFDocument) => {
        page.drawText(REDACTION_TRIAL_TEXT, { ...at, font })
        const annot = doc.context.obj({
          Type: 'Annot',
          Subtype: 'Square',
          Rect: [45, 695, 185, 713],
          C: [0, 0, 0],
          IC: [0, 0, 0],
        })
        page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(annot)]))
      },
    ],
    [
      'white-text',
      (page: PDFPage, font: PDFFont) => {
        page.drawText(REDACTION_TRIAL_TEXT, { ...at, font, color: rgb(1, 1, 1) })
      },
    ],
  ])('%s では元の文字がそのまま取り出せる', async (id, draw) => {
    const trial = REDACTION_METHOD_TRIALS.find((t) => t.id === id)
    expect(await extractText(draw)).toBe(trial?.extracted)
  })

  it('画像だけのPDFに黒い四角を重ねると、文字は0文字でも元の画像がそのまま取り出せる', async () => {
    const photo = fs.readFileSync(path.resolve('docs/experiments/photo-location/test-photo.jpg'))
    const doc = await PDFDocument.create()
    const page = doc.addPage([600, 450])
    page.drawImage(await doc.embedJpg(photo), { x: 0, y: 0, width: 600, height: 450 })
    page.drawRectangle({ x: 100, y: 100, width: 400, height: 250, color: rgb(0, 0, 0) })
    const bytes = await doc.save()

    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = pdfjs.getDocument({ data: bytes.slice(), useWasm: false })
    const content = await (await (await task.promise).getPage(1)).getTextContent()
    await task.destroy()
    expect(content.items).toEqual([])

    const images = (await PDFDocument.load(bytes)).context
      .enumerateIndirectObjects()
      .map(([, obj]) => obj)
      .filter((obj) => obj instanceof PDFRawStream)
      .filter((s) => s.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
    expect(images).toHaveLength(1)
    expect(Buffer.from(images[0].contents).equals(photo)).toBe(true)
  })

  it('候補の自動検出の結果が、ページの説明どおりになる', () => {
    const found = Object.fromEntries(
      buildCandidateTrialRows(CANDIDATE_TRIALS).map((r) => [r.id, r.found])
    )
    expect(found).toEqual({
      'fullwidth-and-brackets': ['電話番号', '電話番号', '郵便番号'],
      'name-and-address': [],
      'spaced-digits': [],
      'order-number': ['マイナンバー候補 (12桁)'],
    })
  })
})

describe('PDF墨消し: 候補の枠が番号の端まで覆う', () => {
  it('半角と全角が混ざる行でも、番号の最初の桁が枠に入る', () => {
    // 半角6pt・全角12ptの行。番号は「TEL 」（半角4文字）の直後から始まる
    const text = 'TEL 03-1234-5678 株式会社サンプル商事の担当者まで'
    const [prefix, phone] = ['TEL ', '03-1234-5678']
    const fullChars = text.length - prefix.length - phone.length - 1
    const widthPt = (prefix.length + phone.length + 1) * 6 + fullChars * 12
    const [c] = detect(box(text, { widthPt }))
    const start = 50 + prefix.length * 6
    expect(c.rect.x * 595).toBeLessThanOrEqual(start)
    expect((c.rect.x + c.rect.width) * 595).toBeGreaterThanOrEqual(start + phone.length * 6)
    // 後ろの社名まで大きく巻き込まない
    expect((c.rect.x + c.rect.width) * 595).toBeLessThan(start + phone.length * 6 + 12)
  })

  it('途中で太字になって文字列が分かれた番号も、1つの枠で覆う', () => {
    const found = detect(
      box('090-', { xPt: 50, widthPt: 24 }),
      box('1234', { xPt: 74, widthPt: 27 }),
      box('-5678', { xPt: 101, widthPt: 31 })
    )
    expect(found.map((c) => c.category)).toEqual(['phone'])
    expect(found[0].rect.x * 595).toBeLessThanOrEqual(50)
    expect((found[0].rect.x + found[0].rect.width) * 595).toBeGreaterThanOrEqual(132)
  })

  it('離れた列や別の行の数字はつながない', () => {
    expect(detect(box('090-', { widthPt: 24 }), box('1234-5678', { xPt: 120 }))).toEqual([])
    expect(detect(box('090-', { widthPt: 24 }), box('1234-5678', { xPt: 74, yPt: 120 }))).toEqual([])
  })

  it('縦に進む文字では、枠も縦長になる', () => {
    const [c] = detect(box('電話 090-1234-5678', { xPt: 100, widthPt: 102, direction: [0, 1] }))
    expect(c.rect.height * 842).toBeGreaterThan(c.rect.width * 595)
    // 「電話 」（半角5つ分 = 30pt）の下から、文字列の終わりまで
    expect(c.rect.y * 842).toBeLessThanOrEqual(130)
    expect((c.rect.y + c.rect.height) * 842).toBeGreaterThanOrEqual(202)
    expect((c.rect.x + c.rect.width) * 595).toBeGreaterThanOrEqual(100)
    expect(c.rect.x * 595).toBeLessThanOrEqual(86)
  })

  it('空白区切りと +81 の電話番号を拾い、年つきの文書番号は郵便番号にしない', () => {
    expect(detect(box('直通 03 1234 5678')).map((c) => c.category)).toEqual(['phone'])
    expect(detect(box('+81-90-1234-5678')).map((c) => c.category)).toEqual(['phone'])
    expect(detect(box('+819012345678')).map((c) => c.category)).toEqual(['phone'])
    expect(detect(box('発行 2026-1234'))).toEqual([])
  })
})
