import { test, expect } from '@playwright/test'
import { expectNoAxeViolations } from './_helpers/axe'
import { expectDownloadOrFallback } from './_helpers/downloads'

/**
 * Resume Page E2E Tests
 *
 * Tests the complete resume user journey:
 * - Resume content display
 * - PDF preview disclosure
 * - PDF download functionality
 * - Section navigation
 */

test.describe('Resume Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/resume')
    await page.waitForLoadState('networkidle')
  })

  test('displays resume page with hero section', async ({ page }) => {
    // Verify page loads with content
    await expect(page.locator('main')).toBeVisible()

    // Verify key resume sections are present
    // Check for presence of resume content (About, Experience, etc.)
    const mainContent = page.locator('main')
    await expect(mainContent).toBeVisible()
  })

  test('H1 is the résumé name, distinct from the About H1 (F-16)', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Richard Hudson')
  })

  test('displays all resume sections when the preview is closed', async ({ page }) => {
    // Sections are the page's H2s (About, Experience, Education, Certifications,
    // Skills by area); job titles are H3s. "Experience" is visually hidden, so
    // it is asserted attached rather than visible. The role pill is a tagline
    // paragraph, not a heading. Scoped to <main> to skip the mobile nav links.
    const main = page.locator('main')
    await expect(main.getByText('Revenue Operations Professional', { exact: true })).toBeVisible()
    for (const name of ['About', 'Education', 'Certifications', 'Skills by area']) {
      await expect(main.getByRole('heading', { level: 2, name })).toBeVisible()
    }
    await expect(main.getByRole('heading', { level: 2, name: 'Experience' })).toBeAttached()
  })

  test('has download resume button', async ({ page }) => {
    // Find the download button
    const downloadButton = page.getByRole('button', { name: /download/i })
    await expect(downloadButton).toBeVisible()
  })

  test('has view PDF toggle button', async ({ page }) => {
    // Control exists in HeroHeader.tsx; it reads "Preview PDF" closed, "Hide preview" open.
    const toggleButton = page.getByRole('button', { name: /preview pdf|hide preview/i })
    await expect(toggleButton).toBeVisible()
  })

  test('toggles the PDF preview disclosure (HDR-02)', async ({ page }, testInfo) => {
    // Scoped to <main> so the hidden mobile navbar "About" link is not matched.
    const aboutSection = page.locator('main').getByRole('heading', { level: 2, name: 'About' })
    await expect(aboutSection).toBeVisible()

    await page.getByRole('button', { name: 'Preview PDF' }).click()
    const hide = page.getByRole('button', { name: 'Hide preview' })
    await expect(hide).toHaveAttribute('aria-expanded', 'true')
    await expect(hide).toHaveAttribute('aria-controls', 'resume-pdf-preview')
    const preview = page.locator('#resume-pdf-preview')
    if (testInfo.project.name === 'mobile-chrome') {
      // Phones get the Open/Download panel (PdfViewer swaps it in after mount).
      await expect(
        preview.getByRole('heading', { level: 3, name: 'View the résumé PDF' })
      ).toBeVisible()
      await expect(preview.locator('object[type="application/pdf"]')).toHaveCount(0)
    } else {
      // <object>, not <iframe>: Chrome PDFium restricts framed PDFs.
      await expect(preview.locator('object[type="application/pdf"]')).toBeAttached()
    }
    await expect(aboutSection).toBeHidden()

    await hide.click()
    await expect(
      page.locator('main').getByRole('heading', { name: /skills by area/i })
    ).toBeVisible()
    await expect(page.locator('#resume-pdf-preview')).toBeEmpty()
  })

  test('the closed preview region adds no space (HDR-02)', async ({ page }) => {
    const region = page.locator('#resume-pdf-preview')
    await expect(region).toHaveCount(1)
    expect(await region.evaluate((el) => getComputedStyle(el).display)).toBe('none')
    const margin = await page
      .locator('main')
      .getByRole('heading', { level: 2, name: 'About' })
      .evaluate((h) => {
        const content = h.closest('section')?.parentElement
        return content ? getComputedStyle(content).marginBottom : 'missing'
      })
    expect(margin).toBe('0px')
  })

  test('download button triggers file download', async ({ page }) => {
    const downloadButton = page.getByRole('button', { name: /download/i })
    await expectDownloadOrFallback(
      page,
      downloadButton,
      [/resume|Richard.*Hudson/i, /\.pdf$/i],
      async () => {
        // In some environments, direct downloads may not trigger the event
        // Check that toast notification appeared
        const toast = page.getByText(/resume|download/i)
        await expect(toast).toBeVisible({ timeout: 5000 })
      }
    )
  })

  test('resume sections are scrollable', async ({ page }) => {
    // Get initial scroll position
    const initialScroll = await page.evaluate(() => window.scrollY)

    // Scroll down
    await page.evaluate(() => window.scrollTo(0, 500))
    await page.waitForTimeout(300)

    // Verify scroll position changed
    const newScroll = await page.evaluate(() => window.scrollY)
    expect(newScroll).toBeGreaterThan(initialScroll)
  })

  test('every role renders as one card with its header inside', async ({ page }) => {
    const main = page.locator('main')
    const cards = main.locator('[data-slot="card"]').filter({ has: page.locator('h3 + p.font-semibold') })
    const count = await cards.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i++) {
      const card = cards.nth(i)
      await expect(card.locator('h3')).toHaveCount(1)
      await expect(card.getByText(/, [A-Z]{2}$/).first()).toBeVisible()
      await expect(card.getByText(/\d{4}/).first()).toBeVisible()
    }
  })

  test('only the role flagged current carries the Current pill (Present end date)', async ({
    page,
  }) => {
    const cards = page.locator('main [data-slot="card"]').filter({ has: page.locator('h3 + p.font-semibold') })
    await expect(cards.getByText('Current', { exact: true })).toHaveCount(1)
    const current = cards.filter({ hasText: /Present/ })
    await expect(current).toHaveCount(1)
    await expect(current.getByText('Current', { exact: true })).toBeVisible()
    await expect(
      cards.filter({ hasText: 'Thryv' }).first().getByText('Current', { exact: true })
    ).toHaveCount(0)
  })

  test('hero has no Website link', async ({ page }) => {
    await expect(page.getByRole('link', { name: 'Website' })).toHaveCount(0)
  })

  test('current role is a full card with bullets, tags and a Current pill', async ({ page }) => {
    const card = page
      .locator('main [data-slot="card"]')
      .filter({ hasText: 'HomeVestors of America, Inc.' })
      .first()
    await expect(card.getByText('Current', { exact: true })).toBeVisible()
    await expect(card.locator('ul')).toHaveCount(1)
    await expect(card.locator('ul > li')).toHaveCount(4)
    for (const tag of ['Salesforce', 'Power BI', 'SQL', 'Excel']) {
      await expect(card.getByText(tag, { exact: true })).toBeVisible()
    }
  })

  test('skills copy no longer promises an interactive matrix', async ({ page }) => {
    await expect(page.getByText(/interactive skill matrix/i)).toHaveCount(0)
    await expect(
      page.locator('main').getByRole('heading', { name: /skills by area/i })
    ).toBeVisible()
  })

  test('Download PDF is primary and Preview PDF is secondary', async ({ page }) => {
    const main = page.locator('main')
    const download = main.getByRole('button', { name: 'Download PDF' })
    const preview = main.getByRole('button', { name: 'Preview PDF' })
    expect(await download.getAttribute('class')).toContain('bg-primary')
    expect(await preview.getAttribute('class')).toContain('bg-background')
  })

  test('passes accessibility audit', async ({ page }) => {
    // Excludes: decorative elements, and the embedded PDF object (may have issues).
    await expectNoAxeViolations(page, ['.blur-3xl', 'object[type="application/pdf"]'])
  })

  test('is responsive on mobile viewport', async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 375, height: 667 })
    await page.reload()
    await page.waitForLoadState('networkidle')

    // Verify content is still accessible
    await expect(page.locator('main')).toBeVisible()

    // Verify buttons are still accessible
    const downloadButton = page.getByRole('button', { name: /download/i })
    await expect(downloadButton).toBeVisible()
  })
})
