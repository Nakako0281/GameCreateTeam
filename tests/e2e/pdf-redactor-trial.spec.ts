import { expect, test } from '@playwright/test'
import { PDFDocument, StandardFonts } from 'pdf-lib'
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
