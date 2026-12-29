import type { Page } from '@playwright/test'

export const ALL_ROUTES = [
  '/',
  '/about/',
  '/privacy/',
  '/terms/',
  '/contact/',
  '/photo-location-trials/',
  '/tools/ai-pii-masker/',
  '/tools/csv-encoding-fixer/',
  '/tools/image-exif-cleaner/',
  '/tools/pdf-redactor/',
  '/tools/pdf-organizer/',
  '/tools/ai-markdown-formatter/',
  '/tools/config-sanitizer/',
  '/tools/text-cleaner/',
  '/tools/offline-qr-password/',
  '/tools/jp-business-days/',
  '/tools/regex-tester-jp/',
]

export function trackRuntimeAndNetwork(page: Page) {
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
