import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { ALL_ROUTES } from './support/site'

/** WCAG 2.0 / 2.1 の A・AA に対応する axe ルールだけを合否判定に使う（Issue #59） */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

async function assertNoA11yViolations(page: Page, contextLabel: string) {
  // 色のトランジション途中の中間色を測らないよう、終わりのある動きの完了を待つ
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity)
  )
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  const summary = violations.flatMap((v) =>
    v.nodes.map(
      (n) =>
        `${v.id} (${v.impact}): ${n.target.join(' ')} — ${[...n.any, ...n.all, ...n.none]
          .map((c) => c.message)
          .join(' / ')}`
    )
  )
  expect(summary, `Accessibility violations in ${contextLabel}`).toEqual([])
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  for (const route of ALL_ROUTES) {
    test(`has no WCAG A/AA violations on ${route} (${vp.name})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(route, { waitUntil: 'networkidle' })
      // 閉じた FAQ・詳細設定の中身も検査対象に含める
      await page.evaluate(() => {
        document.querySelectorAll('main details').forEach((d) => {
          ;(d as HTMLDetailsElement).open = true
        })
      })
      await assertNoA11yViolations(page, `${route} (${vp.name})`)
    })
  }
}

// サンプル実行後にだけ現れる結果表示・警告・バッジも検査する
const SAMPLE_STATES: { route: string; button: string | RegExp; ready?: string }[] = [
  { route: '/tools/ai-pii-masker/', button: 'サンプル文を試す' },
  { route: '/tools/csv-encoding-fixer/', button: 'Shift-JIS サンプルCSVを試す', ready: 'csv-detected-encoding' },
  { route: '/tools/image-exif-cleaner/', button: 'GPS/EXIF入りサンプル画像で検証', ready: 'cleaned-image-card' },
  { route: '/tools/ai-markdown-formatter/', button: 'サンプルを試す', ready: 'md-word-preview' },
  { route: '/tools/config-sanitizer/', button: 'サンプルを試す', ready: 'config-audit-summary' },
  { route: '/tools/pdf-redactor/', button: 'サンプル機密PDFを試す', ready: 'pdf-before-summary' },
  { route: '/tools/text-cleaner/', button: 'サンプル文を試す', ready: 'cleaner-xray-panel' },
  { route: '/tools/offline-qr-password/', button: 'サンプルを試す', ready: 'qr-preview-svg' },
  { route: '/tools/jp-business-days/', button: '連休サンプルを試す', ready: 'offset-result-card' },
]

for (const { route, button, ready } of SAMPLE_STATES) {
  test(`has no WCAG A/AA violations after running the sample on ${route}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(route, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: button }).click()
    if (ready) await expect(page.getByTestId(ready).first()).toBeVisible()
    await assertNoA11yViolations(page, `${route} sample`)
  })
}

test('has no WCAG A/AA violations after loading samples on /tools/pdf-organizer/', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/tools/pdf-organizer/', { waitUntil: 'networkidle' })
  await page.getByTestId('load-sample-pdfs-btn').click()
  await expect(page.getByTestId('organizer-before-summary')).toBeVisible()
  await assertNoA11yViolations(page, '/tools/pdf-organizer/ sample')
})

// 初期状態では描画されない各タブの中身も検査する
for (const route of [
  '/tools/offline-qr-password/',
  '/tools/jp-business-days/',
  '/tools/regex-tester-jp/',
]) {
  test(`has no WCAG A/AA violations in any tab of ${route}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(route, { waitUntil: 'networkidle' })
    const tabs = page.getByRole('tab')
    const count = await tabs.count()
    expect(count).toBeGreaterThan(1)
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).click()
      await assertNoA11yViolations(page, `${route} tab ${i + 1}`)
    }
  })
}
