import fs from 'node:fs'
import { expect, test } from '@playwright/test'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import { REDACTION_TRIAL_TEXT } from '../../src/lib/tools/pdf-redactor-trials'

// ページに載せた「このツールで黒塗りして書き出した → 0文字」を、同じ1行のPDFで確かめる
test('試した結果に載せた1行を黒塗りすると、文字を取り出せない', async ({ page }) => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText(REDACTION_TRIAL_TEXT, { x: 50, y: 700, size: 12, font })
  const buffer = Buffer.from(await doc.save())

  await page.goto('/tools/pdf-redactor/', { waitUntil: 'networkidle' })
  await page
    .getByTestId('pdf-file-input')
    .setInputFiles({ name: 'trial.pdf', mimeType: 'application/pdf', buffer })
  await expect(page.getByTestId('pdf-before-text-chars')).toContainText('19')

  await page.getByRole('button', { name: /PII候補を一括黒塗り/ }).click()
  await expect(page.getByTestId('redaction-box')).toHaveCount(1)
  await page.getByTestId('generate-redacted-pdf-btn').click()
  await expect(page.getByTestId('pdf-after-text-chars')).toContainText('0 文字', { timeout: 20000 })
  await expect(page.getByTestId('pdf-after-text-chars')).not.toContainText(/[1-9]/)
})

// ページに載せた「画像だけのPDF → 黒塗り済みの画像だけが残る」を、書き出したPDFの画像で確かめる
test('画像だけのPDFを黒塗りすると、元の画像は残らず、塗った範囲は黒になる', async ({ page }) => {
  const photo = fs.readFileSync('docs/experiments/photo-location/test-photo.jpg')
  const doc = await PDFDocument.create()
  doc
    .addPage([600, 450])
    .drawImage(await doc.embedJpg(photo), { x: 0, y: 0, width: 600, height: 450 })

  await page.goto('/tools/pdf-redactor/', { waitUntil: 'networkidle' })
  await page.getByTestId('pdf-file-input').setInputFiles({
    name: 'scan.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await doc.save()),
  })
  const stage = page.getByTestId('pdf-page-stage')
  await stage.scrollIntoViewIfNeeded()
  const box = (await stage.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByTestId('redaction-box')).toHaveCount(1)
  await page.getByTestId('generate-redacted-pdf-btn').click()

  const link = page.getByTestId('download-redacted-pdf')
  await expect(link).toBeVisible({ timeout: 20000 })
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  const output = fs.readFileSync(await download.path())
  const images = (await PDFDocument.load(output)).context
    .enumerateIndirectObjects()
    .map(([, obj]) => obj)
    .filter((obj) => obj instanceof PDFRawStream)
    .filter((s) => s.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
  expect(images).toHaveLength(1)
  expect(Buffer.from(images[0].contents).equals(photo)).toBe(false)

  // 中央（塗った範囲）と左上（塗っていない範囲）の明るさ
  const [center, corner] = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const max = (x: number, y: number, w: number, h: number) =>
      ctx
        .getImageData(bitmap.width * x, bitmap.height * y, bitmap.width * w, bitmap.height * h)
        .data.reduce((m, v, i) => (i % 4 === 3 ? m : Math.max(m, v)), 0)
    return [max(0.35, 0.35, 0.3, 0.3), max(0, 0, 0.2, 0.2)]
  }, Buffer.from(images[0].contents).toString('base64'))
  expect(center).toBeLessThan(16)
  expect(corner).toBeGreaterThan(64)
})
