import { test, expect } from '@playwright/test'
import { RESUME_PDF_DOWNLOAD_NAME, RESUME_PDF_PATH } from '../src/lib/resume-pdf'
import { expectDownloadOrFallback } from './_helpers/downloads'
import { openWithoutJs } from './_helpers/hydration'
import { getOnly } from './_helpers/settle'

const RESUME_PDF_PATH_PATTERN = new RegExp(`${RESUME_PDF_PATH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)

/**
 * /resume/view E2E Tests
 *
 * Functional coverage for the dedicated PDF viewer page:
 *   - Page loads (HTTP 200)
 *   - Download PDF button triggers a download
 *   - View Web Version → /resume
 *   - Open in New Tab → RESUME_PDF_PATH
 *   - <object data=...pdf> element renders (desktop engines), is visible with a
 *     height from the first paint, and its loading overlay clears within 8 s
 *   - Phones and narrow widths get the Open/Download panel instead of an <object>
 *   - Without JavaScript the overlay is hidden and the object shows
 *   - PDF asset response carries X-Frame-Options: SAMEORIGIN
 *     (also pinned in security-headers.spec.ts; re-asserted here in the
 *     functional context so a regression breaks the viewer test too)
 */

test.describe('/resume/view page', () => {
  test('page returns 200 OK', async ({ page }) => {
    const response = await page.goto('/resume/view')
    expect(response).not.toBeNull()
    expect(response?.status()).toBe(200)
  })

  test.describe('rendered content', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/resume/view')
      await page.waitForLoadState('networkidle')
    })

    test('Download PDF button triggers a file download', async ({ page }) => {
      // In some headless environments the download may attach to the parent
      // navigation rather than firing a Page download event. Accept either:
      // a real download object OR the link click successfully resolved.
      await expectDownloadOrFallback(
        page,
        page.getByRole('button', { name: /download pdf/i }),
        [/resume/i, /\.pdf$/i],
        async () => {
          // Smoke check the button was wired up.
          await expect(page.getByRole('button', { name: /download pdf/i })).toBeVisible()
        }
      )
    })

    test('View Web Version link points to /resume', async ({ page }) => {
      await expect(
        page.getByRole('link', { name: /view web version/i })
      ).toHaveAttribute('href', '/resume')
    })

    test('Open in New Tab link points to the PDF asset', async ({ page }) => {
      const link = page.locator('a[data-track-location="resume-view"]')
      await expect(link).toHaveAttribute('href', RESUME_PDF_PATH)
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', /noopener/)
    })

    test('renders an <object> embed for the PDF', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name === 'mobile-chrome', 'phones get the panel, not an <object> (D-16)')
      // Per CLAUDE.md, Chrome PDFium has been progressively restricting
      // <iframe src=pdf>, so the viewer must use <object type=application/pdf>.
      const pdfObject = page.locator('object[type="application/pdf"]')
      await expect(pdfObject).toHaveCount(1)
      await expect(pdfObject).toHaveAttribute('data', RESUME_PDF_PATH_PATTERN)
    })
  })

  test('the PDF object is visible from the first paint and the overlay clears', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-chrome', 'phones get the panel, not an <object> (D-16)')
    await page.goto('/resume/view', { waitUntil: 'domcontentloaded' })
    const pdfObject = page.locator('object[type="application/pdf"]')
    await expect(pdfObject).toBeVisible()
    // The old viewer hid the object (display:none, height 0) while loading.
    const box = await pdfObject.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThan(0)
    const style = await pdfObject.evaluate((el) => {
      const cs = getComputedStyle(el)
      return { display: cs.display, visibility: cs.visibility }
    })
    expect(style.display).toBe('block')
    expect(style.visibility).not.toBe('hidden')

    // Chromium's headless shell and WebKit clear only through the 4 s timeout; Firefox may clear on load.
    await expect(page.locator('[data-pdf-overlay]')).toHaveCount(0, { timeout: 8000 })
    await expect(pdfObject).toBeVisible()
    expect((await pdfObject.boundingBox())?.height ?? 0).toBeGreaterThan(0)
    await expect(page.locator('[aria-busy]')).toHaveAttribute('aria-busy', 'false')
  })

  test('phones get the Open/Download panel', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chrome', 'the panel is the phone viewer; other projects are desktop')
    await page.goto('/resume/view')
    await expect(page.locator('object[type="application/pdf"]')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 3, name: 'View the résumé PDF' })).toBeVisible()
    await expect(page.locator('[data-pdf-overlay]')).toHaveCount(0)
    await expect(page.getByText('For the best mobile experience')).toHaveCount(0)

    const anchors = page.locator('a[data-track-location="resume-mobile-fallback"]')
    await expect(anchors).toHaveCount(2)
    const open = anchors.filter({ hasText: 'Open in New Tab' })
    const download = anchors.filter({ hasText: 'Download PDF' })
    await expect(open).toHaveAttribute('href', RESUME_PDF_PATH)
    await expect(open).toHaveAttribute('target', '_blank')
    await expect(open).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(download).toHaveAttribute('download', RESUME_PDF_DOWNLOAD_NAME)
    await expect(download).toHaveAttribute('href', RESUME_PDF_PATH)

    const pdf = await page.request.get(RESUME_PDF_PATH)
    expect(pdf.status()).toBe(200)
    expect(pdf.headers()['content-type']).toContain('application/pdf')

    for (const anchor of [open, download]) {
      await expect(anchor).toBeVisible()
      expect(await anchor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
  })

  for (const width of [320, 390]) {
    test(`narrow desktop width ${width}px gets the panel, unclipped`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'width emulation checked once, in Chromium')
      await getOnly(page)
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/resume/view')
      const heading = page.getByRole('heading', { level: 3, name: 'View the résumé PDF' })
      await expect(heading).toBeVisible()
      await expect(page.locator('object[type="application/pdf"]')).toHaveCount(0)

      const panel = page.locator('a[data-track-location="resume-mobile-fallback"]').first().locator('xpath=ancestor::div[contains(@class,"max-w-2xl")][1]')
      const panelBox = await panel.boundingBox()
      expect(panelBox).not.toBeNull()
      const anchors = page.locator('a[data-track-location="resume-mobile-fallback"]')
      await expect(anchors).toHaveCount(2)
      for (let i = 0; i < 2; i++) {
        const anchor = anchors.nth(i)
        const box = await anchor.boundingBox()
        expect(box).not.toBeNull()
        expect(box?.x ?? 0).toBeGreaterThanOrEqual((panelBox?.x ?? 0) - 1)
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((panelBox?.x ?? 0) + (panelBox?.width ?? 0) + 1)
        expect(await anchor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
    })
  }

  test('without JavaScript the overlay is hidden and the object shows', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'prerendered HTML is engine-independent; runs once')
    const { page, close } = await openWithoutJs(browser, '/resume/view')
    try {
      await expect(page.locator('[data-pdf-overlay]')).toBeHidden()
      const pdfObject = page.locator('object[type="application/pdf"]')
      await expect(pdfObject).toBeVisible()
      expect((await pdfObject.boundingBox())?.height ?? 0).toBeGreaterThan(0)
    } finally {
      await close()
    }
  })

  test('PDF asset response carries X-Frame-Options: SAMEORIGIN', async ({ page }) => {
    // Re-asserting the per-route header carve-out from next.config.js so
    // a regression on the .pdf header rule breaks the viewer-functional
    // suite as well as security-headers.spec.ts.
    const response = await page.request.fetch(RESUME_PDF_PATH)
    expect(response.status()).toBe(200)
    expect(response.headers()['x-frame-options']).toBe('SAMEORIGIN')
  })
})
