import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { stripComments } from '../src/lib/__tests__/source-scan'
import { guardRequests, openWatched, openWithoutJs, watchHydration } from './_helpers/hydration'
import { PROJECT_COUNT } from './_helpers/project-slugs'

/**
 * /projects is prerendered (force-static), so its HTML holds the unfiltered catalog with
 * disabled controls and cannot know ?search= or ?category=. Loading any filtered URL
 * directly must hydrate cleanly (no React #418 page error), apply the filter, keep the
 * controls in the same box and not shift the layout (CLS < 0.1 at 390 and 1440). Category
 * slugs and counts are discovered from src/data/projects.ts. With JavaScript off, a
 * filtered URL shows every catalog card with disabled controls. The card grid has no
 * entrance fade on either side of the swap. Chromium only.
 *
 * GET-only: see _helpers/hydration.ts.
 */

const projectsSource = stripComments(readFileSync(join(process.cwd(), 'src/data/projects.ts'), 'utf8'))

const CATEGORY_COUNTS: Record<string, number> = {}
for (const m of projectsSource.matchAll(/category: '([^']+)'/g)) {
  const slug = m[1] as string
  CATEGORY_COUNTS[slug] = (CATEGORY_COUNTS[slug] ?? 0) + 1
}
const SLUGS = Object.keys(CATEGORY_COUNTS)
const totalCounted = Object.values(CATEGORY_COUNTS).reduce((a, b) => a + b, 0)
if (SLUGS.length < 2 || totalCounted !== PROJECT_COUNT) {
  throw new Error(
    `projects-filter-hydration: found ${SLUGS.length} categories summing to ${totalCounted}, expected at least 2 summing to ${PROJECT_COUNT}`,
  )
}
const FIRST = SLUGS[0] as string

const DEAL_FUNNEL_CATEGORY = /\bid: 'deal-funnel'[\s\S]*?category: '([^']+)'/.exec(projectsSource)?.[1]
if (!DEAL_FUNNEL_CATEGORY) throw new Error('projects-filter-hydration: no category found for deal-funnel')

/** 'revenue-ops' -> 'Revenue Ops': an independent oracle for the trigger text. */
function label(slug: string): string {
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

const WIDTHS = [390, 1440]
const searchbox = (page: Page) => page.getByRole('textbox', { name: 'Search projects' })
const trigger = (page: Page) => page.getByRole('combobox', { name: 'Filter by category' })
const cardsOf = (page: Page) => page.locator('main article')

/** Every card wrapper is fully opaque with no running animation and no entrance-fade class. */
async function expectSettledCards(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll('main article')].every((article) => {
          const wrapper = article.closest('a')?.parentElement
          return (
            wrapper !== null &&
            wrapper !== undefined &&
            getComputedStyle(wrapper).opacity === '1' &&
            wrapper.getAnimations().length === 0 &&
            !wrapper.classList.contains('animate-fade-in-up')
          )
        }),
      ),
    )
    .toBe(true)
}

interface Case {
  name: string
  url: string
  cards: (n: number) => void
  extra?: (page: Page) => Promise<void>
  trigger: string
  input: string
}

const CASES: Case[] = [
  {
    name: 'bare',
    url: '/projects',
    cards: (n) => expect(n).toBe(PROJECT_COUNT),
    trigger: 'All categories',
    input: '',
  },
  ...SLUGS.map(
    (slug): Case => ({
      name: `category ${slug}`,
      url: `/projects?category=${slug}`,
      cards: (n) => expect(n).toBe(CATEGORY_COUNTS[slug]),
      extra: async (page) => {
        expect(new URL(page.url()).searchParams.get('category')).toBe(slug)
      },
      trigger: label(slug),
      input: '',
    }),
  ),
  {
    name: 'search',
    url: '/projects?search=forecast',
    cards: (n) => {
      expect(n).toBeGreaterThan(0)
      expect(n).toBeLessThan(PROJECT_COUNT)
    },
    extra: async (page) => {
      await expect(page.locator('main a[href="/projects/deal-funnel"]').first()).toBeVisible()
    },
    trigger: 'All categories',
    input: 'forecast',
  },
  ...SLUGS.map(
    (slug): Case => ({
      name: `category ${slug} + search`,
      url: `/projects?category=${slug}&search=forecast`,
      cards: (n) => expect(n).toBeLessThanOrEqual(CATEGORY_COUNTS[slug] as number),
      extra: async (page) => {
        if ((await cardsOf(page).count()) === 0) {
          await expect(page.getByRole('heading', { name: 'No projects match your search' })).toBeVisible()
        }
        if (slug === DEAL_FUNNEL_CATEGORY) {
          await expect(page.locator('main a[href="/projects/deal-funnel"]').first()).toBeVisible()
        }
      },
      trigger: label(slug),
      input: 'forecast',
    }),
  ),
  {
    name: 'no matches',
    url: `/projects?category=${FIRST}&search=xyznonexistentproject123`,
    cards: (n) => expect(n).toBe(0),
    extra: async (page) => {
      await expect(page.getByRole('heading', { name: 'No projects match your search' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Clear filters' })).toBeVisible()
    },
    trigger: label(FIRST),
    input: 'xyznonexistentproject123',
  },
  ...(
    [
      ['unknown category', '/projects?category=not-a-category', 'category'],
      ['blank search', '/projects?search=%20%20', 'search'],
      ['display-name category', `/projects?category=${encodeURIComponent(label(FIRST))}`, 'category'],
    ] as const
  ).map(
    ([name, url, param]): Case => ({
      name,
      url,
      cards: (n) => expect(n).toBe(PROJECT_COUNT),
      extra: async (page) => {
        await expect.poll(() => new URL(page.url()).searchParams.has(param)).toBe(false)
      },
      trigger: 'All categories',
      input: '',
    }),
  ),
]

for (const width of WIDTHS) {
  for (const c of CASES) {
    test(`${c.url} @${width}px hydrates with the filter applied (${c.name})`, async ({ page, baseURL }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'hydration is engine-independent; runs once')
      const watch = await openWatched(page, baseURL, width, c.url)

      await expect(trigger(page)).toBeEnabled()
      await expect(searchbox(page)).toBeEnabled()
      await expect(trigger(page)).toHaveText(c.trigger)
      await expect(searchbox(page)).toHaveValue(c.input)

      const cardCount = await cardsOf(page).count()
      c.cards(cardCount)
      await expect(page.getByText(/^\d+ projects?$/)).toHaveText(`${cardCount} ${cardCount === 1 ? 'project' : 'projects'}`)
      await c.extra?.(page)
      if (cardCount > 0) await expectSettledCards(page)

      const cls = await watch.cls()
      testInfo.annotations.push({ type: 'cls', description: `${c.url} @${width}px: ${cls.toFixed(4)}` })
      expect(cls, 'cumulative layout shift').toBeLessThan(0.1)
      expect(watch.errors).toEqual([])
    })
  }
}

for (const url of [`/projects?category=${FIRST}&search=forecast`, `/projects?category=${DEAL_FUNNEL_CATEGORY}`]) {
  test(`${url} without JavaScript shows the whole catalog with disabled controls`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'prerendered HTML is engine-independent; runs once')
    const { page, close } = await openWithoutJs(browser, url)
    try {
      await expect(cardsOf(page)).toHaveCount(PROJECT_COUNT)
      await expect(trigger(page)).toBeDisabled()
      await expect(trigger(page)).toHaveText('All categories')
      await expect(searchbox(page)).toBeDisabled()
      await expect(searchbox(page)).toHaveValue('')
      await expect(page.getByText(`${PROJECT_COUNT} projects`, { exact: true })).toBeVisible()

      const wrappers = await page.evaluate(() =>
        [...document.querySelectorAll('main article')].map((article) => {
          const wrapper = article.closest('a')?.parentElement
          return {
            fade: wrapper?.classList.contains('animate-fade-in-up') ?? null,
            opacity: wrapper ? getComputedStyle(wrapper).opacity : null,
          }
        }),
      )
      expect(wrappers).toHaveLength(PROJECT_COUNT)
      for (const w of wrappers) expect(w).toEqual({ fade: false, opacity: '1' })
    } finally {
      await close()
    }
  })
}

const BOX_URLS = ['/projects', `/projects?category=${DEAL_FUNNEL_CATEGORY}&search=forecast`]

for (const width of WIDTHS) {
  for (const url of BOX_URLS) {
    test(`${url} @${width}px keeps the control boxes across hydration`, async ({ browser, baseURL }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'layout swap is engine-independent; runs once')
      const noJs = await browser.newContext({ javaScriptEnabled: false })
      const live = await browser.newContext()
      try {
        const before = await noJs.newPage()
        await before.setViewportSize({ width, height: 900 })
        await guardRequests(before)
        await before.goto(url)
        await before.evaluate(() => document.fonts.ready)
        const boxesBefore = [await searchbox(before).boundingBox(), await trigger(before).boundingBox()]

        const after = await live.newPage()
        await after.setViewportSize({ width, height: 900 })
        const watch = await watchHydration(after, baseURL)
        await after.goto(url)
        await after.waitForLoadState('networkidle')
        await after.evaluate(() => document.fonts.ready)
        await expect(trigger(after)).toBeEnabled()
        const boxesAfter = [await searchbox(after).boundingBox(), await trigger(after).boundingBox()]

        for (const [i, name] of ['search input', 'category trigger'].entries()) {
          const a = boxesBefore[i]
          const b = boxesAfter[i]
          expect(a, `${name} before`).not.toBeNull()
          expect(b, `${name} after`).not.toBeNull()
          for (const key of ['x', 'y', 'width', 'height'] as const) {
            expect(Math.abs((a?.[key] ?? 0) - (b?.[key] ?? 0)), `${name} ${key}`).toBeLessThanOrEqual(1)
          }
        }
        expect(watch.errors).toEqual([])
      } finally {
        await noJs.close()
        await live.close()
      }
    })
  }
}
