import { test, expect } from '@playwright/test'
import { expectHeadlineStats } from './_helpers/page-checks'
import { YEARS_EXPERIENCE } from '../src/lib/stats'

/**
 * About Page E2E Tests
 *
 * Locks in the 5-section structure introduced by the about-page tighten:
 *   1. Hero (Personal Information)
 *   2. What I Bring
 *   3. Impact & Experience Stats
 *   4. Expertise + Certifications (one section, two grouped subsections)
 *   5. Final CTA
 */

test.describe('/about page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/about')
    await page.waitForLoadState('networkidle')
  })

  test('renders all five sections by their accessible labels', async ({ page }) => {
    await expect(page.getByRole('region', { name: /introduction/i })).toBeVisible()
    await expect(page.getByRole('region', { name: /working principles/i })).toBeVisible()
    await expect(page.getByRole('region', { name: /impact metrics/i })).toBeVisible()
    await expect(page.getByRole('region', { name: /expertise and certifications/i })).toBeVisible()
    await expect(page.getByRole('region', { name: /^contact$/i })).toBeVisible()
  })

  test('hero shows name and primary CTAs', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About Richard Hudson')
    await expect(page.getByRole('link', { name: /view case studies/i }).first()).toBeVisible()
    // CTA is labelled "View Resume" (links to /resume); there is no download CTA here.
    await expect(page.getByRole('link', { name: /view resume/i }).first()).toBeVisible()
  })

  test('the tagline is a styled paragraph and the first h2 is a section (HDR-05)', async ({
    page,
  }) => {
    const main = page.locator('main')
    await expect(
      main.getByRole('heading', { name: 'Revenue Operations Professional' })
    ).toHaveCount(0)
    const tagline = main.locator('p.look-h2', { hasText: 'Revenue Operations Professional' })
    await expect(tagline).toBeVisible()
    const firstH2 = main.locator('h2').first()
    await expect(firstH2).toHaveText('What I Bring to Your Team')
    const read = (el: Element) => {
      const s = getComputedStyle(el)
      return {
        fontFamily: s.fontFamily,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        lineHeight: s.lineHeight,
        letterSpacing: s.letterSpacing,
        color: s.color,
      }
    }
    const taglineStyle = await tagline.evaluate(read)
    const h2Style = await firstH2.evaluate(read)
    expect(taglineStyle).toEqual(h2Style)
    expect(await tagline.evaluate((el) => getComputedStyle(el).marginBottom)).toBe('21px')
  })

  test('every certification title keeps line-height 1 (tailwind-merge 3.7.3, D-17)', async ({
    page,
  }) => {
    const titles = page.locator('section [data-slot="card-title"].font-display')
    const count = await titles.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i++) {
      const style = await titles.nth(i).evaluate((el) => {
        const s = getComputedStyle(el)
        return { lineHeight: s.lineHeight, fontSize: s.fontSize }
      })
      expect(style.lineHeight).toBe(style.fontSize)
    }
  })

  test('years copy reads 10+ years from stats.ts (HDR-05)', async ({ page }) => {
    const main = page.locator('main')
    await expect(main).toContainText(`${YEARS_EXPERIENCE} years working the messy middle`)
    await expect(main).toContainText(`${YEARS_EXPERIENCE} years solving the same problem`)
    // The whole sentence, space included ("I've spent10+ years" once shipped).
    await expect(main).toContainText(
      `I've spent ${YEARS_EXPERIENCE} years learning the difference.`
    )
    await expect(main).not.toContainText('Ten years')
  })

  test('count-up stats settle on the canonical figures after scrolling into view', async ({
    page,
  }) => {
    // Mid-count values ($2.8M+, 252%, ...) are an animation frame, not a defect: the
    // counters must end on the canonical stats.ts values.
    await page.getByRole('region', { name: /impact metrics/i }).scrollIntoViewIfNeeded()
    const region = page.getByRole('region', { name: /impact metrics/i })
    for (const figure of ['$4.2M+', '432%', '2,217%', '10+']) {
      await expect(region.getByText(figure, { exact: true })).toBeVisible({ timeout: 15_000 })
    }
  })

  test('shows core stats once each on the page', async ({ page }) => {
    // Stats grid is the canonical location for these numbers; expertise narrative
    // should not restate them. Asserting once-and-only-once locks in the dedupe.
    await expect(page.getByText('432%')).toHaveCount(1)
    await expect(page.getByText('2,217%')).toHaveCount(1)
  })

  test('final CTA links to projects and contact', async ({ page }) => {
    const finalCta = page.getByRole('region', { name: /^contact$/i })
    await expect(finalCta.getByRole('link', { name: /view case studies/i })).toHaveAttribute(
      'href',
      '/projects'
    )
    await expect(finalCta.getByRole('link', { name: /get in touch/i })).toHaveAttribute(
      'href',
      '/contact'
    )
  })

  test('does not render orphaned/removed sections', async ({ page }) => {
    // Sections that were removed in this PR — guard against accidental re-introduction.
    await expect(page.getByText('Key Strengths & Differentiators')).toHaveCount(0)
    await expect(page.getByText('Core Competencies')).toHaveCount(0)
    // StickyCTA was a fixed-position mobile element; it should no longer mount.
    await expect(page.locator('div.fixed.bottom-0.lg\\:hidden')).toHaveCount(0)
  })

  test('emits Breadcrumb structured data and no invisible FAQ markup', async ({ page }) => {
    const ldScripts = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents()
    const blob = ldScripts.join('\n')
    // FAQPage markup is only allowed for Q&As visible on the page; /about has none.
    expect(blob).not.toContain('"@type":"FAQPage"')
    expect(blob).toContain('"@type":"BreadcrumbList"')
  })

  test('each headline stat renders once with its canonical label (data-stat)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
    await page.setViewportSize({ width: 1440, height: 900 })
    await expectHeadlineStats(page, {
      revenue: 'Partner Revenue Managed',
      'transaction-growth': 'Transaction Growth',
      'network-growth': 'Network Growth',
      years: 'Years Experience',
    })
    await expect(page.getByText('Projects Delivered')).toHaveCount(0)
  })
})
