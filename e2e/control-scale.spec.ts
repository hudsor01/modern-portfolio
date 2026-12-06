import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly, settlePage } from './_helpers/settle'

/**
 * SCALE-02 rendered contract: every control and CTA measures to the shared map
 * (sm 32 / md 40 / lg 48, radius 7, pills full) at 390 and 1440. Chromium-gated
 * (geometry is checked once) and GET-only: it never clicks Send.
 */

const SM = 32
const MD = 40
const LG = 48
const RADIUS = 7
const TOUCH = 44
const TOLERANCE = 0.5

interface Measure {
  h: number
  radius: number
}

async function measure(locator: Locator): Promise<Measure> {
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  if (!box) throw new Error('element has no box')
  const radius = await locator.evaluate((el) => Number.parseFloat(getComputedStyle(el).borderTopLeftRadius))
  return { h: box.height, radius }
}

async function expectControl(locator: Locator, height: number, radius = RADIUS): Promise<void> {
  const m = await measure(locator)
  expect(Math.abs(m.h - height), `height ${m.h} vs ${height}`).toBeLessThanOrEqual(TOLERANCE)
  expect(Math.abs(m.radius - radius), `radius ${m.radius} vs ${radius}`).toBeLessThanOrEqual(
    TOLERANCE,
  )
}

/** CTA that may wrap: at least the scale height, and a touch target. */
async function expectAtLeast(locator: Locator, height: number): Promise<void> {
  const m = await measure(locator)
  expect(m.h, `height ${m.h} >= ${height}`).toBeGreaterThanOrEqual(height - TOLERANCE)
  expect(m.h, `touch target ${m.h}`).toBeGreaterThanOrEqual(TOUCH)
  expect(Math.abs(m.radius - RADIUS), `radius ${m.radius}`).toBeLessThanOrEqual(TOLERANCE)
}

async function expectPill(locator: Locator, height: number): Promise<void> {
  const m = await measure(locator)
  expect(Math.abs(m.h - height), `height ${m.h} vs ${height}`).toBeLessThanOrEqual(TOLERANCE)
  expect(m.radius, `pill radius ${m.radius}`).toBeGreaterThanOrEqual(height / 2 - TOLERANCE)
}

async function eachVisible(locator: Locator, fn: (item: Locator) => Promise<void>): Promise<number> {
  const count = await locator.count()
  let seen = 0
  for (let i = 0; i < count; i++) {
    const item = locator.nth(i)
    if (await item.isVisible()) {
      await fn(item)
      seen += 1
    }
  }
  return seen
}

/** GET-only at `width` x 900 (callers gate to Chromium themselves). */
async function prepareGeometry(page: Page, width: number): Promise<void> {
  await getOnly(page)
  await page.setViewportSize({ width, height: 900 })
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path)
  await settlePage(page)
}

for (const width of [390, 1440]) {
  test.describe(`control scale at ${width}px`, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'geometry checked once, in Chromium')
      await prepareGeometry(page, width)
    })

    test('/contact: fields, icon boxes, textarea and Send', async ({ page }) => {
      await open(page, '/contact')
      const form = page.locator('form')
      const inputs = form.locator('input:not([type=hidden]):not([name=honeypot])')
      expect(await eachVisible(inputs, (i) => expectControl(i, MD))).toBeGreaterThan(0)
      const icons = form.locator('div.absolute.left-3.top-0')
      expect(
        await eachVisible(icons, async (i) => {
          const m = await measure(i)
          expect(Math.abs(m.h - MD)).toBeLessThanOrEqual(TOLERANCE)
        }),
      ).toBeGreaterThan(0)
      const textarea = form.locator('textarea')
      expect((await measure(textarea)).radius).toBeCloseTo(RADIUS, 0)
      const send = form.locator('button[type=submit]')
      await expectControl(send, LG)
      expect((await measure(send)).h).toBeGreaterThanOrEqual(TOUCH)
    })

    test('/tools/pipeline-coverage-calculator: inputs and preset chips', async ({ page }) => {
      await open(page, '/tools/pipeline-coverage-calculator')
      const inputs = page.locator('main input:not([type=hidden])')
      expect(await eachVisible(inputs, (i) => expectControl(i, MD))).toBeGreaterThan(0)
      const chips = page.getByRole('button', { name: /\(\d+%\)$/ })
      expect(await eachVisible(chips, (c) => expectPill(c, SM))).toBeGreaterThan(0)
    })

    test('/projects: search and category select', async ({ page }) => {
      await open(page, '/projects')
      await expectControl(page.locator('[data-slot="input"]').first(), MD)
      await expectControl(page.getByRole('combobox', { name: 'Filter by category' }), MD)
    })

    test('/: hero and closing CTAs', async ({ page }) => {
      await open(page, '/')
      const main = page.locator('main')
      for (const name of ['View My Work', 'Resume', 'Start a Conversation', 'View Resume']) {
        await expectControl(main.getByRole('link', { name, exact: true }).first(), LG)
      }
      const hero = main.locator('a[data-track-location="home-hero"]')
      expect(await eachVisible(hero, (a) => expectControl(a, LG))).toBe(3)
    })

    test('/about, /resume, /resume/view: lg CTAs', async ({ page }) => {
      await open(page, '/about')
      const about = page.locator('a[data-track-location="about-cta"]')
      expect(await eachVisible(about, (a) => expectControl(a, LG))).toBeGreaterThan(0)

      await open(page, '/resume')
      const resumeCtas = [
        page.getByRole('button', { name: /Download PDF|Downloading/ }),
        page.getByRole('button', { name: 'Preview PDF' }),
        page.getByRole('link', { name: "Let's Connect" }),
      ]
      for (const cta of resumeCtas) await expectControl(cta.first(), LG)

      await open(page, '/resume/view')
      await expectControl(page.getByRole('link', { name: 'View Web Version' }), LG)
      await expectControl(page.locator('a[data-track-location="resume-view"]'), LG)
      const panel = page.locator('a[data-track-location="resume-mobile-fallback"]')
      if (width === 390) {
        expect(await eachVisible(panel, (a) => expectControl(a, LG))).toBe(2)
      } else {
        await expect(panel).toHaveCount(0)
      }
      await expectControl(page.getByRole('button', { name: 'Download PDF' }), LG)
    })

    test('/tools: every tool CTA is at least lg', async ({ page }) => {
      await open(page, '/tools')
      const ctas = page.getByRole('link', { name: /^Open / })
      expect(await eachVisible(ctas, (c) => expectAtLeast(c, LG))).toBeGreaterThan(0)
    })

    test('/projects/revenue-kpi: case-study CTAs', async ({ page }) => {
      await open(page, '/projects/revenue-kpi')
      await expectAtLeast(page.getByRole('link', { name: 'Start a conversation' }).last(), LG)
      const secondary = page.getByRole('link', { name: 'All case studies' }).last()
      const m = await measure(secondary)
      expect(m.h).toBeGreaterThanOrEqual(LG - TOLERANCE)
      expect(Math.abs(m.radius - RADIUS)).toBeLessThanOrEqual(TOLERANCE)
    })

    test('header Let\'s Talk', async ({ page }) => {
      await open(page, '/')
      if (width >= 768) {
        const cta = page.locator('a[data-track-location="nav"]')
        await expectControl(cta, SM)
      } else {
        await page.getByRole('button', { name: 'Open menu' }).click()
        const cta = page.locator('a[data-track-location="nav-mobile"]')
        await expectAtLeast(cta, LG)
      }
    })

    test('/blog: search, tag chips and pagination', async ({ page, request }) => {
      test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
      await open(page, '/blog')
      await expectControl(page.getByLabel('Search blog posts'), MD)
      const chips = page.locator('button[aria-pressed]')
      expect(await eachVisible(chips, (c) => expectPill(c, MD))).toBeGreaterThan(0)
      // Pagination renders only when there is more than one page; the result count says
      // which, so a missing nav is checked against it rather than silently measuring nothing.
      const nav = page.getByRole('navigation', { name: 'Blog pages' })
      const count = (await page.getByTestId('blog-result-count').textContent()) ?? ''
      if (/, page \d+ of \d+/.test(count)) {
        await expect(nav).toHaveCount(1)
        const pages = nav.locator('a')
        expect(
          await eachVisible(pages, async (a) => {
            const m = await measure(a)
            expect(Math.abs(m.h - MD), `page link height ${m.h}`).toBeLessThanOrEqual(TOLERANCE)
          }),
        ).toBeGreaterThan(0)
      } else {
        await expect(nav).toHaveCount(0)
        test.info().annotations.push({ type: 'note', description: `single page: ${count}` })
      }
    })
  })
}

test.describe('control weight at 1440px', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'geometry checked once, in Chromium')
    await prepareGeometry(page, 1440)
  })

  async function weights(locator: Locator): Promise<string[]> {
    return locator.evaluateAll((els) =>
      els
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .map((el) => getComputedStyle(el).fontWeight),
    )
  }

  test('asChild CTAs render their requested weight', async ({ page }) => {
    await open(page, '/')
    const home = await weights(page.locator('a[data-slot="button"].font-semibold'))
    expect(home.length).toBeGreaterThanOrEqual(3)
    expect(new Set(home)).toEqual(new Set(['600']))
    // No weight class: Button's font-medium (500), the same as a real <button>.
    const explore = page.locator('main a[data-slot="button"]', { hasText: 'Explore Projects' })
    expect(await weights(explore)).toEqual(['500'])

    await open(page, '/about')
    const about = await weights(page.locator('a[data-slot="button"].font-semibold'))
    expect(about.length).toBeGreaterThanOrEqual(2)
    expect(new Set(about)).toEqual(new Set(['600']))
  })
})
