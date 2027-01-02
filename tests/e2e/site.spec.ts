import { expect, test, type Page } from '@playwright/test'
import { ALL_ROUTES, trackRuntimeAndNetwork } from './support/site'

async function assertNoLayoutViolations(page: Page, contextLabel: string) {
  const violations = await page.evaluate((ctx) => {
    const vw = document.documentElement.clientWidth
    const TOL = 1.5
    const issues: string[] = []

    const isElementVisible = (el: Element): boolean => {
      let cur: Element | null = el
      while (cur && cur !== document.documentElement) {
        if (cur.classList?.contains('sr-only')) return false
        if (cur.tagName === 'DETAILS' && !(cur as HTMLDetailsElement).open) {
          const summary = cur.querySelector(':scope > summary')
          if (!summary || !summary.contains(el)) return false
        }
        const cs = window.getComputedStyle(cur)
        if (
          cs.display === 'none' ||
          cs.visibility === 'hidden' ||
          Number(cs.opacity) === 0
        ) {
          return false
        }
        cur = cur.parentElement
      }
      const r = el.getBoundingClientRect()
      return r.width > 1 && r.height > 1
    }

    const getHorizontalScrollAncestor = (el: Element): Element | null => {
      let cur = el.parentElement
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const ox = window.getComputedStyle(cur).overflowX
        if (ox === 'auto' || ox === 'scroll') return cur
        cur = cur.parentElement
      }
      return null
    }

    const hasPositionedAncestorBefore = (
      el: Element,
      stopAt: Element
    ): boolean => {
      let cur: Element | null = el
      while (cur && cur !== stopAt) {
        const pos = window.getComputedStyle(cur).position
        if (pos === 'absolute' || pos === 'fixed') return true
        cur = cur.parentElement
      }
      return false
    }

    const describeEl = (el: Element): string => {
      const tag = el.tagName.toLowerCase()
      const testId = el.getAttribute('data-testid')
      const id = el.id ? `#${el.id}` : ''
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28)
      return `${tag}${id}${testId ? `[data-testid="${testId}"]` : ''}${txt ? `("${txt}")` : ''}`
    }

    // 1. Viewport bounds & parent card bounds on interactive/content elements
    const targets = Array.from(
      document.querySelectorAll(
        'header a, header button, header summary, nav a, main a, main button, main input, main select, main textarea, main summary, main code, [data-testid]'
      )
    )
    for (const el of targets) {
      if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg') continue
      if (!isElementVisible(el)) continue
      const scrollAnc = getHorizontalScrollAncestor(el)
      if (scrollAnc) continue

      const r = el.getBoundingClientRect()
      if (r.left < -TOL || r.right > vw + TOL) {
        issues.push(
          `[${ctx}] VIEWPORT_OVERFLOW: ${describeEl(el)} rect=[${r.left.toFixed(1)}..${r.right.toFixed(1)}] vw=${vw}`
        )
      }

      if (el.closest('main')) {
        const card = el.parentElement?.closest(
          '.rounded-xl, .rounded-2xl, section, article, details'
        )
        if (
          card &&
          isElementVisible(card) &&
          !getHorizontalScrollAncestor(card) &&
          window.getComputedStyle(card).overflowX !== 'auto' &&
          window.getComputedStyle(card).overflowX !== 'scroll' &&
          !hasPositionedAncestorBefore(el, card)
        ) {
          const cr = card.getBoundingClientRect()
          if (r.left < cr.left - TOL || r.right > cr.right + TOL) {
            issues.push(
              `[${ctx}] CARD_OVERFLOW: ${describeEl(el)} rect=[${r.left.toFixed(1)}..${r.right.toFixed(1)}] card=[${cr.left.toFixed(1)}..${cr.right.toFixed(1)}]`
            )
          }
        }
      }
    }

    // 2. Internal text overflow on buttons / nowrap badges / links (catches shrunk grid buttons)
    const textContainers = Array.from(
      document.querySelectorAll('header a, main button, main [data-testid]')
    )
    for (const el of textContainers) {
      if (!isElementVisible(el)) continue
      if (getHorizontalScrollAncestor(el)) continue
      const cs = window.getComputedStyle(el)
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') {
        continue
      }
      if (el.tagName !== 'BUTTON' && cs.whiteSpace !== 'nowrap') continue

      const er = el.getBoundingClientRect()
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        if (!(node.nodeValue || '').trim()) continue
        const parentEl = node.parentElement
        if (!parentEl || !isElementVisible(parentEl)) continue
        if (hasPositionedAncestorBefore(parentEl, el)) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        const tr = range.getBoundingClientRect()
        if (tr.width > 0.5 && (tr.left < er.left - TOL || tr.right > er.right + TOL)) {
          issues.push(
            `[${ctx}] TEXT_OVERFLOW: ${describeEl(el)} text=[${tr.left.toFixed(1)}..${tr.right.toFixed(1)}] box=[${er.left.toFixed(1)}..${er.right.toFixed(1)}]`
          )
          break
        }
      }
    }

    // 3. Native <select> option text clipping check
    const selects = Array.from(
      document.querySelectorAll('main select')
    ) as HTMLSelectElement[]
    if (selects.length > 0) {
      const probe = document.createElement('span')
      probe.style.position = 'fixed'
      probe.style.left = '-9999px'
      probe.style.top = '0'
      probe.style.visibility = 'hidden'
      probe.style.whiteSpace = 'nowrap'
      document.body.appendChild(probe)
      try {
        for (const sel of selects) {
          if (!isElementVisible(sel)) continue
          const cs = window.getComputedStyle(sel)
          probe.style.fontFamily = cs.fontFamily
          probe.style.fontSize = cs.fontSize
          probe.style.fontWeight = cs.fontWeight
          probe.style.letterSpacing = cs.letterSpacing

          const padL = parseFloat(cs.paddingLeft) || 0
          const padR = parseFloat(cs.paddingRight) || 0
          const availableWidth = sel.clientWidth - padL - padR - 20

          for (const opt of Array.from(sel.options)) {
            probe.textContent = opt.text
            const textWidth = probe.getBoundingClientRect().width
            if (textWidth > availableWidth + TOL) {
              issues.push(
                `[${ctx}] SELECT_OPTION_CLIP: ${describeEl(sel)} option="${opt.text}" textWidth=${textWidth.toFixed(1)} > available=${availableWidth.toFixed(1)}`
              )
              break
            }
          }
        }
      } finally {
        probe.remove()
      }
    }

    // 4. Effective visual bounds overlap between sibling items in Grid / Flex rows
    const containers = Array.from(
      document.querySelectorAll('header nav, main div, main section')
    )
    for (const container of containers) {
      if (!isElementVisible(container)) continue
      const ccs = window.getComputedStyle(container)
      if (!ccs.display.includes('grid') && !ccs.display.includes('flex')) continue
      if (ccs.overflowX === 'auto' || ccs.overflowX === 'scroll') continue

      const children = Array.from(container.children).filter((ch) => {
        if (!isElementVisible(ch)) return false
        const pos = window.getComputedStyle(ch).position
        return pos !== 'absolute' && pos !== 'fixed'
      })
      if (children.length < 2) continue

      const bounds = children.map((ch) => {
        const base = ch.getBoundingClientRect()
        let left = base.left
        let right = base.right
        const top = base.top
        const bottom = base.bottom

        const chOx = window.getComputedStyle(ch).overflowX
        if (chOx !== 'auto' && chOx !== 'scroll' && chOx !== 'hidden') {
          for (const desc of Array.from(ch.querySelectorAll('*'))) {
            if (desc instanceof SVGElement && desc.tagName.toLowerCase() !== 'svg') {
              continue
            }
            if (!isElementVisible(desc)) continue
            if (hasPositionedAncestorBefore(desc, ch)) continue
            const anc = getHorizontalScrollAncestor(desc)
            if (anc && ch.contains(anc)) continue
            const dr = desc.getBoundingClientRect()
            if (dr.left < left) left = dr.left
            if (dr.right > right) right = dr.right
          }
        }
        return { el: ch, left, right, top, bottom }
      })

      for (let i = 0; i < bounds.length; i++) {
        for (let j = i + 1; j < bounds.length; j++) {
          const a = bounds[i]
          const b = bounds[j]
          const vOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          const hOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          if (vOverlap > 4 && hOverlap > TOL) {
            issues.push(
              `[${ctx}] SIBLING_OVERLAP: ${describeEl(a.el)} [${a.left.toFixed(1)}..${a.right.toFixed(1)}] overlaps ${describeEl(b.el)} [${b.left.toFixed(1)}..${b.right.toFixed(1)}]`
            )
          }
        }
      }
    }

    return issues
  }, contextLabel)

  expect(violations, `Layout violations in ${contextLabel}`).toEqual([])
}

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  for (const route of ALL_ROUTES) {
    test(`renders ${route} cleanly without errors, horizontal overflow, or mid-word heading splits (${vp.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      const tracker = trackRuntimeAndNetwork(page)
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

      // Issue #93: 要素単位の画面外はみ出し・カード外はみ出し・テキスト溢れ・兄弟重なり検査
      await assertNoLayoutViolations(page, `${route} (${vp.name})`)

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

      // 閉じた <details> を展開した状態でも要素のはみ出しがないことを検査
      await page.evaluate(() => {
        document.querySelectorAll('main details').forEach((d) => {
          ;(d as HTMLDetailsElement).open = true
        })
      })
      await assertNoLayoutViolations(page, `${route} (${vp.name}, details-open)`)

      expect(tracker.consoleErrors).toEqual([])
      expect(tracker.pageErrors).toEqual([])
      expect(tracker.externalRequests).toEqual([])
    })
  }

  test(`links /contact/ to the user feedback template (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    const tracker = trackRuntimeAndNetwork(page)
    // Issue #41: /contact/ の主要導線がユーザー用フィードバックテンプレート専用であることを検証
    await page.goto('/contact/', { waitUntil: 'networkidle' })
    const feedbackCta = page.getByRole('link', { name: /不具合報告フォームを開く/ })
    await expect(feedbackCta).toBeVisible()
    const feedbackHref = await feedbackCta.getAttribute('href')
    expect(feedbackHref).toContain('template=user_feedback.md')

    // ADR-007 §3-1: GitHub 以外の連絡先（メール）と運営者名を、/contact/・/about/・/privacy/ に載せ続ける
    const mailHref = 'mailto:nakako.temotobox@gmail.com'
    await expect(page.locator(`a[href="${mailHref}"]`)).toBeVisible()
    for (const route of ['/about/', '/privacy/']) {
      await page.goto(route, { waitUntil: 'networkidle' })
      await expect(page.locator(`main a[href="${mailHref}"]`)).toBeVisible()
      await expect(page.locator('main')).toContainText('nakako')
    }

    expect(tracker.consoleErrors).toEqual([])
    expect(tracker.pageErrors).toEqual([])
    expect(tracker.externalRequests).toEqual([])
  })

  test(`aligns #tools anchor cleanly below sticky header and keeps dynamic tool states overflow-free (${vp.name})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    const tracker = trackRuntimeAndNetwork(page)

    // Issue #98: トップページ内および下層ページからの「ツール一覧」遷移で sticky header と重ならないこと
    for (const startRoute of ['/', '/about/']) {
      await page.goto(startRoute, { waitUntil: 'networkidle' })
      await page.locator('header a[href="/#tools"]').click()
      await page.waitForURL('**/#tools')
      const pos = await page.evaluate(() => {
        const header = document.querySelector('header')!
        const tools = document.querySelector('#tools')!
        const firstCard = tools.querySelector('a')!
        return {
          scrollY: window.scrollY,
          headerBottom: header.getBoundingClientRect().bottom,
          toolsTop: tools.getBoundingClientRect().top,
          firstCardBottom: firstCard.getBoundingClientRect().bottom,
          vh: window.innerHeight,
        }
      })
      expect(pos.scrollY).toBeGreaterThan(0)
      const clearance = pos.toolsTop - pos.headerBottom
      expect(
        clearance,
        `#tools clearance from sticky header from ${startRoute} (${vp.name})`
      ).toBeGreaterThanOrEqual(8)
      expect(
        clearance,
        `#tools excessive gap from sticky header from ${startRoute} (${vp.name})`
      ).toBeLessThanOrEqual(48)
      expect(pos.firstCardBottom).toBeLessThanOrEqual(pos.vh)
    }

    // Issue #93: サンプル実行後の動的UI状態でも要素はみ出し・重なりがゼロであること
    await page.goto('/tools/text-cleaner/', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'サンプル文を試す' }).click()
    await assertNoLayoutViolations(page, `/tools/text-cleaner/ sample (${vp.name})`)

    await page.goto('/tools/ai-pii-masker/', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'サンプル文を試す' }).click()
    await page
      .getByTestId('custom-terms-input')
      .fill('VERY_LONG_CUSTOM_CONFIDENTIAL_PROJECT_CODE_NAME_2026_ALPHA_OMEGA')
    await page.getByTestId('add-custom-term-btn').click()
    await assertNoLayoutViolations(page, `/tools/ai-pii-masker/ sample (${vp.name})`)

    await page.goto('/tools/jp-business-days/', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '連休サンプルを試す' }).click()
    await assertNoLayoutViolations(page, `/tools/jp-business-days/ offset (${vp.name})`)
    await page.getByRole('tab', { name: '支払期日・和暦' }).click()
    await assertNoLayoutViolations(page, `/tools/jp-business-days/ payment (${vp.name})`)

    await page.goto('/tools/regex-tester-jp/', { waitUntil: 'networkidle' })
    await assertNoLayoutViolations(page, `/tools/regex-tester-jp/ initial (${vp.name})`)
    await page.getByRole('tab', { name: '置換シミュレーター' }).click()
    await assertNoLayoutViolations(page, `/tools/regex-tester-jp/ replace (${vp.name})`)
    await page.getByRole('tab', { name: '実装コード・関数出力' }).click()
    await assertNoLayoutViolations(page, `/tools/regex-tester-jp/ snippets (${vp.name})`)
    await page.getByTestId('regex-pattern-input').fill('(a+)+$')
    await page.getByTestId('regex-test-text').fill(`${'a'.repeat(25)}!`)
    await assertNoLayoutViolations(page, `/tools/regex-tester-jp/ redos-guard (${vp.name})`)

    expect(tracker.consoleErrors).toEqual([])
    expect(tracker.pageErrors).toEqual([])
    expect(tracker.externalRequests).toEqual([])
  })
}

const interactiveToolRoutes: string[] = []

/**
 * 1ツール1テストで実操作を検証する。どのツールでも共通して
 * 「外部送信0件・実行時エラー0件・ブラウザ保存0件・URLへの入力混入なし」を必ず確認する。
 */
function testToolInteraction(
  route: string,
  run: (page: Page) => Promise<void>
) {
  interactiveToolRoutes.push(route)
  test(`proves zero external transmission during interactive use of ${route}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    const tracker = trackRuntimeAndNetwork(page)
    await page.goto(route, { waitUntil: 'networkidle' })

    await run(page)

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
    expect(tracker.consoleErrors).toEqual([])
    expect(tracker.pageErrors).toEqual([])
    expect(tracker.externalRequests).toEqual([])
  })
}

testToolInteraction('/tools/ai-pii-masker/', async (page) => {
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

  // Issue #97: カスタムマスク語の Chip 追加・1文字バリデーション・個別削除（localStorage未保存既定）
  const customInput = page.getByTestId('custom-terms-input')
  await customInput.fill('森')
  await page.getByTestId('add-custom-term-btn').click()
  await expect(page.getByTestId('custom-term-error')).toContainText('2文字以上')
  await customInput.fill('新サーバー')
  await customInput.press('Enter')
  await expect(page.getByTestId('custom-term-chip')).toHaveCount(1)
  await expect(page.getByTestId('custom-term-chip').first()).toContainText('新サーバー')
  expect(await page.locator('#pii-masked-textarea').inputValue()).toContain('[CUSTOM_1]')
  await page.getByRole('button', { name: '「新サーバー」を削除' }).click()
  await expect(page.getByTestId('custom-term-chip')).toHaveCount(0)
  expect(await page.locator('#pii-masked-textarea').inputValue()).toContain('新サーバー')
})

testToolInteraction('/tools/csv-encoding-fixer/', async (page) => {
  await page.getByRole('button', { name: 'Shift-JIS サンプルCSVを試す' }).click()
  await expect(page.getByTestId('csv-detected-encoding')).toContainText('SJIS')
  await expect(page.getByText('佐藤 花子')).toBeVisible()
  await page.getByLabel('氏名の扱い').selectOption('mask')
  await expect(page.getByRole('cell', { name: '***' }).first()).toBeVisible()

  // Shift-JIS で表せない文字は「?」に置き換わるため、出力形式で Shift-JIS を選んだときだけ警告する
  await page.getByLabel('出力形式').selectOption('sjis')
  await expect(page.getByTestId('csv-sjis-loss-warning')).toHaveCount(0)
  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'yen-and-dash.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('品目,金額\r\nコピー用紙,\u00A51200\r\n定例会,4月\u20146月\r\n', 'utf8'),
  })
  await page.getByLabel('出力形式').selectOption('sjis')
  const warning = page.getByTestId('csv-sjis-loss-warning')
  await expect(warning).toContainText('2種類（計2個）')
  await expect(warning).toContainText('U+00A5')
  await page.getByLabel('出力形式').selectOption('utf8-bom')
  await expect(warning).toHaveCount(0)
})

testToolInteraction('/tools/image-exif-cleaner/', async (page) => {
  await page.getByRole('button', { name: 'GPS/EXIF入りサンプル画像で検証' }).click()
  const card = page.getByTestId('cleaned-image-card').first()
  await expect(card).toBeVisible()
  await expect(card).toContainText('GPS位置情報IFD (0x8825)')
  await expect(card).toContainText('削除後再検査: 検出 0 件')
})

testToolInteraction('/tools/ai-markdown-formatter/', async (page) => {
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
})

testToolInteraction('/tools/config-sanitizer/', async (page) => {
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
})

testToolInteraction('/tools/pdf-redactor/', async (page) => {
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
})

testToolInteraction('/tools/pdf-organizer/', async (page) => {
  await page.getByTestId('load-sample-pdfs-btn').click()
  await expect(page.getByTestId('organizer-before-summary')).toBeVisible()
  await expect(page.getByTestId('organizer-before-risk-count')).toContainText('件検出')
  expect(await page.getByTestId('organizer-page-card').count()).toBe(3)

  // 丁合: 表2ページ・裏1ページのサンプルを交互に並べ、枚数違いの警告を出す
  const collate = page.getByTestId('organizer-collate')
  const secondCard = page.getByTestId('organizer-page-card').nth(1)
  const backName = await page
    .getByTestId('collate-back-select')
    .locator('option:checked')
    .innerText()
  await collate.getByRole('button', { name: '1枚目の裏から' }).click()
  await expect(page.getByTestId('collate-message')).toContainText('表2ページ・裏1ページ')
  await expect(secondCard).toContainText(backName.split('（')[0])
  // 裏面と同じファイルを表面に選ぶと、表と裏が入れ替わる
  const backId = await page.getByTestId('collate-back-select').inputValue()
  await page.getByTestId('collate-front-select').selectOption(backId)
  await expect(page.getByTestId('collate-back-select')).not.toHaveValue(backId)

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
})

testToolInteraction('/tools/text-cleaner/', async (page) => {
  await page.getByRole('button', { name: 'サンプル文を試す' }).click()
  const xrayPanel = page.getByTestId('cleaner-xray-panel')
  await expect(xrayPanel).toBeVisible()
  await expect(xrayPanel).toContainText('[ZWSP U+200B]')
  await expect(xrayPanel).toContainText('[部首:')

  const cleanerOut = page.locator('#text-cleaner-output')
  const formCleanVal = await cleanerOut.inputValue()
  expect(formCleanVal).toContain('(株)サンプル商事')
  expect(formCleanVal).toContain('株式会社テスト企画')
  expect(formCleanVal).toContain('令和6年度')
  expect(formCleanVal).toContain('第(1)四半期')
  expect(formCleanVal).toContain('0120-345-678')
  expect(formCleanVal).toContain('150mm')
  expect(formCleanVal).toContain('山田太郎様')
  expect(formCleanVal).toContain('髙橋様')

  const changeList = page.getByTestId('cleaner-change-list')
  await expect(changeList).toBeVisible()
  await expect(changeList).toContainText('変更内訳:')
  await expect(changeList).toContainText('(株)')
  await expect(changeList).toContainText('保護維持: 人名・旧字異体字')

  const presetGroup = page.getByRole('group', { name: '用途プリセット' })
  await presetGroup.getByRole('button', { name: '不可視・部首のみ' }).click()
  const stdCleanVal = await cleanerOut.inputValue()
  expect(stdCleanVal).toContain('大阪支社の髙橋様')
  expect(stdCleanVal).toContain('山田太郎様')
  expect(stdCleanVal).toContain('㈱')
  await expect(xrayPanel).toContainText('[機種依存:㈱(維持)]')

  await page.getByLabel(/人名・旧字異体字も新字体へ変換/).check()
  expect(await cleanerOut.inputValue()).toContain('高橋様')

  // 検査のみでは直さないので、残っている見えない文字を「0件」と表示しない（#173）
  const status = page.getByTestId('cleaner-after-status')
  await expect(status).toContainText('出力の不可視・危険文字 0件')
  await presetGroup.getByRole('button', { name: '検査のみ' }).click()
  await expect(status).toContainText('検査のみ: 出力は入力のままです')
  await expect(status).toContainText('出力にゼロ幅・特殊空白 1件残存')
  await expect(status).not.toContainText('0件')
})

testToolInteraction('/tools/offline-qr-password/', async (page) => {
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
})

testToolInteraction('/tools/jp-business-days/', async (page) => {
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
})

test('営業日計算は、開いた日の日付から始まる（L-46）', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-03-09T15:30:00Z')) // JST では 3/10
  await page.goto('/tools/jp-business-days/', { waitUntil: 'networkidle' })
  await expect(page.locator('#offset-base-date')).toHaveValue('2027-03-10')
  await expect(page.getByTestId('monthly-visual-calendar')).toContainText('2027年（令和9年）3月')
  await page.getByRole('button', { name: '連休サンプルを試す' }).click()
  await page.getByRole('button', { name: '初期値に戻す' }).click()
  await expect(page.locator('#offset-base-date')).toHaveValue('2027-03-10')
  await page.getByRole('tab', { name: '期間の日数' }).click()
  await expect(page.getByTestId('range-business-days')).toContainText('22')
})

testToolInteraction('/tools/regex-tester-jp/', async (page) => {
  await expect(page.getByTestId('regex-match-count-badge')).toContainText(
    '2 件一致'
  )
  await expect(
    page.getByTestId('regex-number-check-badge').first()
  ).toContainText('法人番号の検査数字（7）と一致')

  const regexPresetGroup = page.getByRole('group', {
    name: '日本語実務プリセット',
  })
  await regexPresetGroup
    .getByRole('button', { name: '電話番号（固定・携帯・0120）' })
    .click()
  await expect(page.getByTestId('regex-match-count-badge')).toContainText(
    '6 件一致'
  )

  const regexTabs = page.getByRole('tablist', { name: '検証結果表示切替' })
  await regexTabs.getByRole('tab', { name: '置換シミュレーター' }).click()
  const replacedOut = await page
    .getByTestId('regex-replace-output')
    .inputValue()
  expect(replacedOut).toContain('090-****-5678')
  expect(replacedOut).toContain('03-****-0123')

  await page.getByTestId('regex-pattern-input').fill('(a+)+$')
  await page.getByTestId('regex-test-text').fill('aaaa')
  await expect(page.getByTestId('regex-warnings-list')).toContainText('ReDoS')
})

test('covers every published tool route with an interactive zero-transmission test', () => {
  const publishedToolRoutes = ALL_ROUTES.filter((r) => r.startsWith('/tools/'))
  expect([...interactiveToolRoutes].sort()).toEqual([...publishedToolRoutes].sort())
})

test('migrates legacy comma-separated custom terms in localStorage into chips and cleans up on opt-out', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'localbox.ai-pii-masker.custom-terms.v1',
      'プロジェクトX, 取引先A社\n極秘コード99'
    )
  })
  await page.goto('/tools/ai-pii-masker/', { waitUntil: 'networkidle' })
  await expect(page.getByTestId('custom-term-chip')).toHaveCount(3)
  await expect(page.getByTestId('remember-custom-terms-checkbox')).toBeChecked()

  await page.locator('#pii-source-textarea').fill('取引先A社のプロジェクトXについて連絡します。')
  const masked = await page.locator('#pii-masked-textarea').inputValue()
  expect(masked).toContain('[CUSTOM_1]の[CUSTOM_2]')
  expect(masked).not.toContain('取引先A社')
  expect(masked).not.toContain('プロジェクトX')

  // チェック解除で新旧両キーが削除されること
  await page.getByTestId('remember-custom-terms-checkbox').uncheck()
  const localLen = await page.evaluate(() => window.localStorage.length)
  expect(localLen).toBe(0)
})

// global.css の overflow-x: clip により、表がはみ出しても横スクロールに出ないため、座標で確かめる（#177）
test('撮影場所のページの表が、390px でも欠けずに読める', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/photo-location-trials/', { waitUntil: 'networkidle' })
  const tables = page.getByTestId('photo-result-table')
  await expect(tables).toHaveCount(2)
  const overflowing = await tables.evaluateAll((els) =>
    els.flatMap((el) => {
      const right = Math.min(el.parentElement!.getBoundingClientRect().right, window.innerWidth) + 1
      return [el, ...el.querySelectorAll('th, td')]
        .filter((c) => c.getBoundingClientRect().right > right || c.scrollWidth > c.clientWidth + 1)
        .map((c) => c.textContent)
    })
  )
  expect(overflowing).toEqual([])
})
