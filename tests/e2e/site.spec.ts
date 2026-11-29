import { expect, test, type Page } from '@playwright/test'

const ALL_ROUTES = [
  '/',
  '/about/',
  '/privacy/',
  '/terms/',
  '/contact/',
  '/tools/ai-pii-masker/',
  '/tools/llm-cost-calculator/',
  '/tools/csv-encoding-fixer/',
  '/tools/image-exif-cleaner/',
  '/tools/pdf-redactor/',
  '/tools/pdf-organizer/',
  '/tools/ai-markdown-formatter/',
  '/tools/config-sanitizer/',
  '/tools/text-cleaner/',
  '/tools/offline-qr-password/',
  '/tools/jp-business-days/',
]

function trackRuntimeAndNetwork(page: Page) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const externalRequests: string[] = []

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text())
    }
  })
  page.on('pageerror', (err) => {
    pageErrors.push(err.message)
  })
  page.on('request', (req) => {
    const url = req.url()
    if (url.startsWith('data:') || url.startsWith('blob:')) return
    const parsed = new URL(url)
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
      externalRequests.push(url)
    }
  })

  return { consoleErrors, pageErrors, externalRequests }
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`renders all pages cleanly without errors, horizontal overflow, or mid-word heading splits (${vp.name})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    const tracker = trackRuntimeAndNetwork(page)

    for (const route of ALL_ROUTES) {
      await page.goto(route, { waitUntil: 'networkidle' })
      const h1Count = await page.locator('h1').count()
      expect(h1Count).toBe(1)

      const overflow = await page.evaluate(() => {
        return (
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
        )
      })
      expect(overflow, `Horizontal overflow on ${route} (${vp.name})`).toBeLessThanOrEqual(1)

      // Issue #43: ビルド時自動バージョン表示とメタ情報の検証
      const metaVersion = await page
        .locator('meta[name="app-version"]')
        .getAttribute('content')
      expect(metaVersion, `Missing/invalid app-version meta on ${route}`).toMatch(
        /^v\d+\.\d+\.\d+\+[0-9a-z]+$/i
      )
      const footerVersion = page.getByTestId('app-version')
      await expect(footerVersion).toBeVisible()
      await expect(footerVersion).toHaveText(/^v\d+\.\d+\.\d+ \([0-9a-z]+\)$/i)

      // Issue #46: h1 内フレーズおよびカタカナ/英数字単語が途中で折り返されないことを物理座標で検証
      const typographyResult = await page.evaluate(() => {
        const h1 = document.querySelector('h1')
        if (!h1) return { phraseCount: 0, violations: ['h1 missing'] }

        const countLines = (range: Range) => {
          const rects = Array.from(range.getClientRects()).filter(
            (r) => r.width > 0.5 && r.height > 0.5
          )
          const lineBuckets = new Set(rects.map((r) => Math.round(r.top / 6)))
          return lineBuckets.size
        }

        const violations: string[] = []
        const phrases = Array.from(h1.querySelectorAll('.heading-phrase'))
        for (const el of phrases) {
          const range = document.createRange()
          range.selectNodeContents(el)
          const lines = countLines(range)
          if (lines !== 1) {
            violations.push(`Phrase wrapped across ${lines} lines: "${el.textContent}"`)
          }
        }

        const walker = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT)
        let node: Node | null
        while ((node = walker.nextNode())) {
          const text = node.textContent || ''
          const wordRegex = /[ァ-ヶー]{2,}|[A-Za-z0-9]{2,}/g
          for (const match of text.matchAll(wordRegex)) {
            if (match.index === undefined) continue
            const range = document.createRange()
            range.setStart(node, match.index)
            range.setEnd(node, match.index + match[0].length)
            const lines = countLines(range)
            if (lines !== 1) {
              violations.push(`Word split across ${lines} lines: "${match[0]}"`)
            }
          }
        }

        return { phraseCount: phrases.length, violations }
      })

      expect(
        typographyResult.phraseCount,
        `Expected h1 .heading-phrase elements on ${route} (${vp.name})`
      ).toBeGreaterThan(0)
      expect(
        typographyResult.violations,
        `Heading word/phrase wrap violations on ${route} (${vp.name})`
      ).toEqual([])
    }

    // Issue #41: /contact/ の主要導線がユーザー用フィードバックテンプレート専用であることを検証
    await page.goto('/contact/', { waitUntil: 'networkidle' })
    const feedbackCta = page.getByRole('link', { name: /不具合報告フォームを開く/ })
    await expect(feedbackCta).toBeVisible()
    const feedbackHref = await feedbackCta.getAttribute('href')
    expect(feedbackHref).toContain('template=user_feedback.md')

    expect(tracker.consoleErrors).toEqual([])
    expect(tracker.pageErrors).toEqual([])
    expect(tracker.externalRequests).toEqual([])
  })
}

test('proves zero external transmission across interactive execution of all 11 published tools', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const tracker = trackRuntimeAndNetwork(page)

  // 1. AI PII Masker
  await page.goto('/tools/ai-pii-masker/', { waitUntil: 'networkidle' })
  const manualReviewNotice = page.getByTestId('pii-manual-review-notice')
  await expect(manualReviewNotice).toBeVisible()
  await expect(manualReviewNotice).toContainText('自動検出には漏れの可能性があります')
  await expect(manualReviewNotice).toContainText('目視で確認')
  await page.getByRole('button', { name: 'サンプル文を試す' }).click()
  const maskedVal = await page.locator('#pii-masked-textarea').inputValue()
  expect(maskedVal).toContain('[ORG_1]の[PERSON_1]')
  expect(maskedVal).toContain('[EMAIL_1]')
  expect(maskedVal).toContain('[TEL_1]')
  expect(maskedVal).toContain('[ZIP_1]')
  expect(maskedVal).toContain('[IP_1]')
  expect(maskedVal).toContain('[ID12_1]')
  expect(maskedVal).toContain('[SECRET_1]')
  expect(maskedVal).toContain('[SECRET_2]')
  expect(maskedVal).not.toContain('株式会社サンプル商事')
  expect(maskedVal).not.toContain('佐藤太郎様')
  expect(maskedVal).not.toContain('sato.taro@example.co.jp')
  expect(maskedVal).not.toContain('090-1234-5678')
  expect(maskedVal).not.toContain('sk-proj-example1234567890abcdef')

  const restoredVal = await page.locator('#ai-restored-output').inputValue()
  expect(restoredVal).toContain('株式会社サンプル商事の佐藤太郎様宛て')
  expect(restoredVal).toContain('sato.taro@example.co.jp')
  expect(restoredVal).toContain('090-1234-5678')
  expect(restoredVal).toContain('192.168.10.25')
  expect(restoredVal).toContain('sk-proj-example1234567890abcdef')
  expect(restoredVal).not.toMatch(/\[[A-Z0-9]+_\d+\]/)
  await expect(page.getByTestId('pii-unresolved-warning')).toHaveCount(0)

  // 2. LLM Cost Calculator
  await page.goto('/tools/llm-cost-calculator/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '英語コードレビュー' }).click()
  await page.locator('#monthly-requests').fill('5000')
  await page.getByLabel('Batch API（50%割引・対応モデル）').check()
  await expect(page.getByText('Batch 50%OFF').first()).toBeVisible()
  const costTable = page.locator('table')
  await expect(costTable.getByText('GPT-6.2 Sol', { exact: true })).toBeVisible()
  await expect(costTable.getByText('Claude Sonnet 5.5', { exact: true })).toBeVisible()
  await expect(costTable.getByText('Gemini 4 Argon', { exact: true })).toBeVisible()
  await expect(costTable.getByText('DeepSeek-V4.1-Flash', { exact: true })).toBeVisible()

  const filterGroup = page.getByRole('group', { name: 'プロバイダ絞り込み' })
  await filterGroup.getByRole('button', { name: 'Google' }).click()
  await expect(costTable.getByText('Gemini 4 Argon', { exact: true })).toBeVisible()
  await expect(costTable.getByText('GPT-6.2 Sol', { exact: true })).toHaveCount(0)
  await filterGroup.getByRole('button', { name: 'すべて' }).click()
  await expect(costTable.getByText('GPT-6.2 Sol', { exact: true })).toBeVisible()

  // Issue #79: コスパ×性能マップ（散布図）とベンチマーク棒グラフの操作・表示検証
  const viewTablist = page.getByRole('tablist', { name: '比較ビュー切替' })
  await viewTablist.getByRole('tab', { name: 'コスパ×性能マップ' }).click()
  await expect(page.getByTestId('llm-scatter-panel')).toBeVisible()
  await expect(page.getByTestId('llm-pareto-svg')).toBeVisible()
  await expect(page.getByTestId('scatter-selected-detail')).toBeVisible()
  const metricGroup = page.getByRole('group', { name: 'ベンチマーク評価軸' })
  await metricGroup.getByRole('button', { name: 'コーディング' }).click()
  await expect(page.getByTestId('llm-scatter-panel')).toContainText('実務コーディング')

  await viewTablist.getByRole('tab', { name: 'ベンチマーク棒グラフ' }).click()
  const barsPanel = page.getByTestId('llm-bars-panel')
  await expect(barsPanel).toBeVisible()
  await expect(barsPanel.getByText('Claude Fable 5.2')).toBeVisible()
  await viewTablist.getByRole('tab', { name: '料金テーブル' }).click()

  const tokensText = await page.getByTestId('effective-input-tokens').textContent()
  expect(Number((tokensText || '0').replace(/,/g, ''))).toBeGreaterThan(20)

  // 3. CSV Encoding Fixer
  await page.goto('/tools/csv-encoding-fixer/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Shift-JIS サンプルCSVを試す' }).click()
  await expect(page.getByTestId('csv-detected-encoding')).toContainText('SJIS')
  await expect(page.getByText('佐藤 花子')).toBeVisible()
  await page.getByLabel('氏名の扱い').selectOption('mask')
  await expect(page.getByRole('cell', { name: '***' }).first()).toBeVisible()

  // 4. Image EXIF Cleaner
  await page.goto('/tools/image-exif-cleaner/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'GPS/EXIF入りサンプル画像で検証' }).click()
  const card = page.getByTestId('cleaned-image-card').first()
  await expect(card).toBeVisible()
  await expect(card).toContainText('GPS位置情報IFD (0x8825)')
  await expect(card).toContainText('削除後再検査: 検出 0 件 (安全)')

  // 5. AI Markdown Formatter
  await page.goto('/tools/ai-markdown-formatter/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'サンプルを試す' }).click()
  const wordPreview = page.getByTestId('md-word-preview')
  await expect(wordPreview).toContainText('四半期業務改善レポート案')
  await expect(wordPreview).toContainText('営業企画')
  await expect(wordPreview).toContainText('# このコードブロック内の # や ** や | は変換されません')

  const mdInput = page.locator('#md-source-input')
  const sampleVal = await mdInput.inputValue()
  await mdInput.fill(
    `${sampleVal}\n\n![tracker](https://example.invalid/pixel.png)\n[xss](javascript:alert(1))`
  )
  const securityNotice = page.getByTestId('md-security-notice')
  await expect(securityNotice).toBeVisible()
  await expect(securityNotice).toContainText('外部画像の自動読み込み（1件）')
  await expect(securityNotice).toContainText('安全でないリンクスキーム（1件）')
  await expect(wordPreview.locator('img')).toHaveCount(0)

  const targetGroup = page.getByRole('group', { name: '出力先の選択' })
  await targetGroup.getByRole('button', { name: /Excel表抽出/ }).click()
  const tableCard = page.getByTestId('extracted-table-card').first()
  await expect(tableCard).toBeVisible()
  await expect(tableCard).toContainText('営業企画')
  await expect(tableCard).toContainText('00124')

  await targetGroup.getByRole('button', { name: 'Slack' }).click()
  const slackVal = await page.locator('#md-slack-output').inputValue()
  expect(slackVal).toContain('*高い効果*')
  expect(slackVal).toContain('<https://example.com/docs/guide?section=2|公式ガイドライン>')
  expect(slackVal).not.toContain('utm_source')

  await targetGroup.getByRole('button', { name: 'メール・平文' }).click()
  const plainVal = await page.locator('#md-plain-output').inputValue()
  expect(plainVal).toContain('■ 四半期業務改善レポート案')
  expect(plainVal).toContain('status=**ok**')
  expect(plainVal).not.toContain('**高い効果**')

  // 6. Config Sanitizer
  await page.goto('/tools/config-sanitizer/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'サンプルを試す' }).click()
  const sanitizerOut = page.locator('#config-sanitized-output')
  const envSanitized = await sanitizerOut.inputValue()
  expect(envSanitized).toContain('NODE_ENV=production')
  expect(envSanitized).toContain(
    'TEMPLATE_DSN=postgres://${DB_USER}:${DB_PASS}@${DB_HOST}:5432/app'
  )
  expect(envSanitized).toContain('export API_KEY="<REDACTED>"')
  expect(envSanitized).not.toContain('demo_api_key_sample_99112233')
  expect(envSanitized).not.toContain('p@ss#word123')
  expect(envSanitized).not.toContain('MIIEvQIBADANBgkqhkiG9w0')

  const auditSummary = page.getByTestId('config-audit-summary')
  await expect(auditSummary).toBeVisible()
  await expect(auditSummary).toContainText('マスク合計')
  await auditSummary.click()
  const findingsTable = page.getByTestId('config-findings-table')
  await expect(findingsTable).toBeVisible()
  const findingsText = (await findingsTable.textContent()) || ''
  expect(findingsText).not.toContain('demo_api_key_sample_99112233')
  expect(findingsText).not.toContain('p@ss#word123')

  const styleGroup = page.getByRole('group', { name: '置換スタイル' })
  await styleGroup.getByRole('button', { name: '.env.example' }).click()
  expect(await sanitizerOut.inputValue()).toContain('JWT_SECRET=YOUR_JWT_SECRET')

  const outputFormatGroup = page.getByRole('group', { name: '出力形式' })
  await outputFormatGroup.getByRole('button', { name: 'YAML' }).click()
  expect(await sanitizerOut.inputValue()).toContain('JWT_SECRET: YOUR_JWT_SECRET')

  await outputFormatGroup.getByRole('button', { name: 'JSON' }).click()
  const convertedJson = JSON.parse(await sanitizerOut.inputValue()) as Record<string, string>
  expect(convertedJson.NODE_ENV).toBe('production')
  expect(convertedJson.JWT_SECRET).toBe('YOUR_JWT_SECRET')

  await styleGroup.getByRole('button', { name: '<REDACTED>' }).click()
  await page.getByLabel('サンプル種別').selectOption('yaml')
  const yamlSanitized = await sanitizerOut.inputValue()
  expect(yamlSanitized).toContain('app.conf: <REDACTED>')
  expect(yamlSanitized).not.toContain('---\n---')
  expect(yamlSanitized).not.toContain('YXBpX2tleT1kZW1vX3NlY3JldF92YWx1ZV8yMDI2Cg==')
  expect(yamlSanitized).not.toContain('c2FtcGxlX2s4c190b2tlbl8yMDI2')

  // 7. PDF Redactor
  await page.goto('/tools/pdf-redactor/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'サンプル機密PDFを試す' }).click()
  await expect(page.getByTestId('pdf-before-summary')).toBeVisible()
  const beforeCharsText = await page.getByTestId('pdf-before-text-chars').textContent()
  expect(Number((beforeCharsText || '0').replace(/[^0-9]/g, ''))).toBeGreaterThan(100)
  await expect(page.getByTestId('pdf-before-risk-count')).toContainText('件検出')

  const bulkPiiBtn = page.getByRole('button', { name: /PII候補を一括黒塗り/ })
  await expect(bulkPiiBtn).toBeVisible()
  await bulkPiiBtn.click()
  expect(await page.getByTestId('redaction-box').count()).toBeGreaterThan(0)

  await page.getByTestId('generate-redacted-pdf-btn').click()
  await expect(page.getByTestId('pdf-redacted-result')).toBeVisible({ timeout: 20000 })
  await expect(page.getByTestId('pdf-after-text-chars')).toContainText('0 文字')
  await expect(page.getByTestId('pdf-after-metadata-count')).toContainText('0 件')
  const downloadHref = await page
    .getByTestId('download-redacted-pdf')
    .getAttribute('href')
  expect(downloadHref).toMatch(/^blob:/)

  // 8. PDF Organizer
  await page.goto('/tools/pdf-organizer/', { waitUntil: 'networkidle' })
  await page.getByTestId('load-sample-pdfs-btn').click()
  await expect(page.getByTestId('organizer-before-summary')).toBeVisible()
  await expect(page.getByTestId('organizer-before-risk-count')).toContainText('件検出')
  expect(await page.getByTestId('organizer-page-card').count()).toBe(3)

  await page.getByTestId('generate-organized-pdf-btn').click()
  await expect(page.getByTestId('organizer-output-result')).toBeVisible({ timeout: 20000 })
  await expect(page.getByTestId('organizer-after-risk-count')).toContainText('0 件')
  const mergedHref = await page
    .getByTestId('download-organized-pdf')
    .first()
    .getAttribute('href')
  expect(mergedHref).toMatch(/^blob:/)

  // 範囲分割モード（2ファイル + ZIP一括保存）の検証
  await page
    .getByRole('group', { name: '出力モードの選択' })
    .getByRole('button', { name: '範囲指定で分割出力' })
    .click()
  await page.getByTestId('split-range-input').fill('1-2, 3')
  await page.getByTestId('generate-organized-pdf-btn').click()
  await expect(page.getByTestId('download-organized-zip')).toBeVisible({ timeout: 20000 })
  const zipHref = await page
    .getByTestId('download-organized-zip')
    .getAttribute('href')
  expect(zipHref).toMatch(/^blob:/)
  expect(await page.getByTestId('download-organized-pdf').count()).toBe(2)

  // 9. Text Cleaner
  await page.goto('/tools/text-cleaner/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'サンプル文を試す' }).click()
  const xrayPanel = page.getByTestId('cleaner-xray-panel')
  await expect(xrayPanel).toBeVisible()
  await expect(xrayPanel).toContainText('[ZWSP U+200B]')
  await expect(xrayPanel).toContainText('[部首:')

  const cleanerOut = page.locator('#text-cleaner-output')
  const stdCleanVal = await cleanerOut.inputValue()
  expect(stdCleanVal).toContain('大阪支社の髙橋様')
  expect(stdCleanVal).toContain('山田太郎様')

  const presetGroup = page.getByRole('group', { name: '用途プリセット' })
  await presetGroup.getByRole('button', { name: 'フォーム・CSV提出' }).click()
  const formCleanVal = await cleanerOut.inputValue()
  expect(formCleanVal).toContain('(株)サンプル商事')
  expect(formCleanVal).toContain('令和6年度')
  expect(formCleanVal).toContain('第(1)四半期')
  expect(formCleanVal).toContain('0120-345-678')
  expect(formCleanVal).toContain('150mm')
  expect(formCleanVal).toContain('髙橋様')

  await page.getByLabel(/人名・旧字異体字も新字体へ変換/).check()
  expect(await cleanerOut.inputValue()).toContain('高橋様')

  // 10. Offline QR & Password Studio
  await page.goto('/tools/offline-qr-password/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'サンプルを試す' }).click()
  await expect(page.getByTestId('qr-preview-svg')).toBeVisible()
  await expect(page.getByTestId('wifi-pw-mini-strength')).toContainText('強度:')
  await page.getByText(/QR詳細設定・格納文字列の確認/).click()
  await expect(page.getByTestId('qr-encoded-payload')).toHaveValue(
    'WIFI:T:WPA;S:Temoto_Guest_5G;P:Guest\\:9mK4-p7X2-w8N3;;'
  )

  const qrTypeGroup = page.getByRole('group', { name: 'QRコードの種類' })
  await qrTypeGroup.getByRole('button', { name: 'URL・テキスト' }).click()
  await page.locator('#qr-text-input').fill('javascript:alert(1)')
  await expect(page.getByTestId('qr-empty-state')).toContainText(
    '危険なスキーム'
  )
  await page
    .locator('#qr-text-input')
    .fill('https://temotobox.com/docs/verify?mode=local')
  await expect(page.getByTestId('qr-preview-svg')).toBeVisible()

  const mainTabs = page.getByRole('tablist', { name: '機能モード切替' })
  await mainTabs.getByRole('tab', { name: 'パスワード生成・診断' }).click()
  await expect(page.getByTestId('pw-offline-limit-notice')).toBeVisible()
  await page.getByRole('button', { name: '弱点診断サンプル' }).click()
  await expect(page.getByTestId('pw-strength-meter')).toContainText('危険')
  await expect(page.getByTestId('pw-findings-list')).toContainText('頻出語')

  await page.getByTestId('generate-password-btn').click()
  const generatedPw = await page.locator('#pw-target-input').inputValue()
  expect(generatedPw.length).toBe(18)
  await expect(page.getByTestId('pw-nist-badge')).toContainText(
    'NIST SP 800-63B-4 単体認証推奨基準'
  )
  await page.getByTestId('apply-pw-to-wifi-btn').click()
  await expect(page.locator('#wifi-password-input')).toHaveValue(generatedPw)

  // 11. Japanese Business Days & Wareki Simulator
  await page.goto('/tools/jp-business-days/', { waitUntil: 'networkidle' })
  await expect(page.getByTestId('offset-result-card')).toBeVisible()
  await expect(page.getByTestId('monthly-visual-calendar')).toBeVisible()

  await page.getByRole('button', { name: '連休サンプルを試す' }).click()
  await expect(page.getByTestId('offset-target-date')).toContainText(
    '2026年9月30日（水）'
  )
  const skippedList = page.getByTestId('skipped-holidays-list')
  await expect(skippedList).toContainText('敬老の日')
  await expect(skippedList).toContainText('国民の休日')
  await expect(skippedList).toContainText('秋分の日')
  await expect(
    await page.getByTestId('download-schedule-csv').getAttribute('href')
  ).toMatch(/^blob:/)

  const bizTabs = page.getByRole('tablist', { name: '計算モード切替' })
  await bizTabs.getByRole('tab', { name: '期間の日数' }).click()
  await expect(page.getByTestId('range-business-days')).toContainText('19')
  await expect(page.getByTestId('range-working-hours')).toContainText('152')

  await bizTabs.getByRole('tab', { name: '支払期日・和暦' }).click()
  await expect(page.getByTestId('payment-adjusted-date')).toContainText(
    '2026年12月31日（木）'
  )
  await expect(page.getByTestId('bank-yearend-notice')).toBeVisible()
  await page
    .getByRole('button', { name: /銀行休業日（12\/31〜1\/3）/ })
    .click()
  await expect(page.getByTestId('payment-adjusted-date')).toContainText(
    '2026年12月30日（水）'
  )

  await page.locator('#payment-tx-date').fill('2028-08-15')
  await expect(page.getByTestId('estimated-equinox-badge')).toBeVisible()

  const storageState = await page.evaluate(() => ({
    localLen: window.localStorage.length,
    sessionLen: window.sessionStorage.length,
    search: window.location.search,
    hash: window.location.hash,
  }))
  expect(storageState).toEqual({
    localLen: 0,
    sessionLen: 0,
    search: '',
    hash: '',
  })

  // 全ツール実操作中、外部送信が0件であることを確認
  expect(tracker.consoleErrors).toEqual([])
  expect(tracker.pageErrors).toEqual([])
  expect(tracker.externalRequests).toEqual([])
})
