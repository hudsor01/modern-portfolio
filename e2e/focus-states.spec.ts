import { expect, test, type Locator, type Page } from '@playwright/test'
import { paginationLinkClass, type PaginationLinkKind } from '../src/lib/blog-pagination'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly, settleTransitions } from './_helpers/settle'
import { resolveColor } from './_helpers/style-probes'
import { tabTo } from './_helpers/tab-to'

/**
 * STATE-01 keyboard focus: one indicator per control type. Every target gets the single
 * global `*:focus-visible { outline: 2px solid var(--color-ring); outline-offset: 2px }`
 * and no box-shadow change of its own (Input and outline Button carry a resting shadow-xs,
 * so the focused shadow is compared with the same element's unfocused shadow, never with
 * `none`). Each case asserts `:focus-visible` matches before reading a style, so a pointer
 * focus can never pass silently. Colours are compared with a probe element resolving
 * `var(--color-ring)`, never an rgb literal (ring and primary share a value).
 *
 * Reaching a control: Tab, bounded. WebKit's Tab skips links, buttons and radios (only text
 * fields take it), so there a non-text control is reached with Shift then `focus()`, which
 * yields `:focus-visible` there (25-01 gating). Nothing is submitted: every page goes
 * through getOnly.
 *
 * Pagination: /blog renders its nav only above BLOG_PAGE_SIZE (24) posts, and the e2e
 * database holds fewer, so the real nav never renders here. The page-link cases run on a
 * standalone, script-free document served by `page.route`, linking the production stylesheets
 * of `/`, so no React tree exists to hydrate over the probe (the version injected into main
 * raced hydration on webkit, 25.1 audit). Its links carry paginationLinkClass's exact strings
 * (src/lib/blog-pagination.ts); blog-list.test.tsx pins that BlogList renders every
 * pagination link with those strings.
 */

const DESKTOP = { width: 1440, height: 900 }
const CALCULATOR = '/tools/pipeline-coverage-calculator'

interface FocusTarget {
  id: string
  route: string
  /** Text fields are reachable by Tab in every engine; everything else needs the WebKit fallback. */
  text?: boolean
  /** Resolves the element carrying the outline (the scorecard proxy is a label, not the radio). */
  locate: (page: Page) => Locator
  /** Resolves the element that receives focus when it differs from `locate`. */
  focusable?: (page: Page) => Locator
  /** Needs the database (routes that render DB content). */
  needsDatabase?: boolean
  /** Scroll to the bottom first so a scroll-gated control renders. */
  scrollToBottom?: boolean
  /** Runs before navigation (registers the pagination probe route). */
  setup?: (page: Page) => Promise<void>
}

const STRETCHED_CARD_ROUTES = [
  { route: '/projects', db: false },
  { route: '/blog', db: true },
  { route: 'category', db: true },
]

const PAGINATION_KINDS: PaginationLinkKind[] = ['step', 'page', 'current']

const PAGINATION_PROBE = '/__pagination-probe'

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

/**
 * Serve a standalone, script-free document at PAGINATION_PROBE: the production stylesheets of `/`
 * plus the pagination nav. Registered after getOnly, so this handler runs first for the probe URL
 * (Playwright runs route handlers in reverse registration order).
 */
async function routePaginationProbe(page: Page): Promise<void> {
  const home = await page.request.get('/')
  expect(home.ok(), 'GET / for its stylesheets').toBe(true)
  const html = await home.text()
  const hrefs: string[] = []
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = /\brel="([^"]*)"/i.exec(tag)?.[1] ?? ''
    const href = /\bhref="([^"]*)"/i.exec(tag)?.[1]
    if (href && rel.split(/\s+/).includes('stylesheet')) hrefs.push(href.replace(/&amp;/g, '&'))
  }
  expect(hrefs.length, 'stylesheets linked by /').toBeGreaterThan(0)
  const link = (kind: PaginationLinkKind, text: string, attrs: Record<string, string>) =>
    `<a href="/blog?page=2" class="${escapeAttr(paginationLinkClass(kind))}" data-kind="${kind}"` +
    Object.entries(attrs)
      .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
      .join('') +
    `>${text}</a>`
  const body =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pagination probe</title>' +
    hrefs.map((href) => `<link rel="stylesheet" href="${escapeAttr(href)}">`).join('') +
    '</head><body><main id="main-content">' +
    '<nav aria-label="Blog pages" class="mt-12 flex flex-wrap items-center justify-center gap-2">' +
    link('step', 'Previous', { rel: 'prev' }) +
    link('page', '1', { 'aria-label': 'Page 1' }) +
    link('current', '2', { 'aria-label': 'Page 2', 'aria-current': 'page' }) +
    '</nav></main></body></html>'
  await page.route(`**${PAGINATION_PROBE}`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }),
  )
}

const paginationLink = (page: Page, kind: PaginationLinkKind) =>
  page.locator(`nav[aria-label="Blog pages"] a[data-kind="${kind}"]`)

const FOCUS_TARGETS: FocusTarget[] = [
  {
    id: 'nav-link',
    route: '/',
    locate: (page) => page.getByTestId('main-nav-list').getByRole('link', { name: 'About' }),
  },
  { id: 'wordmark', route: '/', locate: (page) => page.locator('header a[href="/"]').first() },
  {
    id: 'nav-cta',
    route: '/',
    locate: (page) => page.locator('header').getByRole('link', { name: "Let's Talk" }),
  },
  {
    id: 'cta-primary',
    route: '/',
    locate: (page) => page.locator('main a[data-slot="button"]').first(),
  },
  {
    id: 'cta-outline',
    route: '/',
    locate: (page) => page.locator('main a[data-slot="button"]', { hasText: 'Resume' }).first(),
  },
  { id: 'footer-link', route: '/', locate: (page) => page.locator('footer a').first() },
  {
    id: 'breadcrumb',
    route: CALCULATOR,
    locate: (page) => page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').first(),
  },
  {
    id: 'input',
    route: '/projects',
    text: true,
    locate: (page) => page.locator('[data-slot="input"]').first(),
  },
  {
    id: 'select-trigger',
    route: '/projects',
    locate: (page) => page.getByRole('combobox', { name: 'Filter by category' }),
  },
  {
    id: 'card-link',
    route: '/projects',
    // The link holds focus; the enclosing card draws the outline (stretched pattern, D-04).
    locate: (page) =>
      page.locator('main [data-slot="card"]:has(a[data-card-link][href^="/projects/"])').first(),
    focusable: (page) => page.locator('main a[data-card-link][href^="/projects/"]').first(),
  },
  { id: 'text-input', route: '/contact', text: true, locate: (page) => page.locator('#name') },
  { id: 'textarea', route: '/contact', text: true, locate: (page) => page.locator('#message') },
  {
    id: 'send',
    route: '/contact',
    locate: (page) => page.locator('form button[type="submit"]'),
  },
  {
    id: 'contact-tile',
    route: '/contact',
    locate: (page) => page.locator('a[href*="linkedin.com"]').first(),
  },
  {
    id: 'calc-input',
    route: CALCULATOR,
    text: true,
    locate: (page) => page.getByLabel('Revenue target (this period)'),
  },
  {
    id: 'calc-chip',
    route: CALCULATOR,
    locate: (page) => page.getByRole('button', { name: /^SMB \/ transactional/ }),
  },
  {
    id: 'tool-cta',
    route: '/tools',
    locate: (page) => page.getByRole('link', { name: /^Open / }).first(),
  },
  {
    id: 'scorecard-proxy',
    route: '/tools/revops-maturity-scorecard',
    locate: (page) => page.locator('fieldset label:has(input:focus-visible)'),
    focusable: (page) => page.locator('fieldset input[type="radio"]').first(),
  },
  {
    id: 'blog-search',
    route: '/blog',
    text: true,
    needsDatabase: true,
    locate: (page) => page.getByLabel('Search blog posts'),
  },
  {
    id: 'tag-pill',
    route: '/blog',
    needsDatabase: true,
    locate: (page) => page.locator('main button[aria-pressed="false"]').first(),
  },
  ...PAGINATION_KINDS.map(
    (kind): FocusTarget => ({
      id: kind === 'page' ? 'page-link' : `page-link-${kind}`,
      route: PAGINATION_PROBE,
      setup: routePaginationProbe,
      locate: (page) => paginationLink(page, kind),
    }),
  ),
  {
    id: 'back-button',
    route: '/projects/revenue-kpi',
    locate: (page) => page.getByTestId('back-button'),
  },
  {
    id: 'scroll-to-top',
    route: '/about',
    scrollToBottom: true,
    locate: (page) => page.getByRole('button', { name: 'Scroll to top' }),
  },
]

interface Outline {
  fv: boolean
  outlineStyle: string
  outlineWidth: string
  outlineOffset: string
  outlineColor: string
  boxShadow: string
}

/** `focused` is the element holding focus when it is not the outlined one (the scorecard label). */
async function readOutline(target: Locator, focused: Locator = target): Promise<Outline> {
  const fv = await focused.evaluate((el) => el.matches(':focus-visible'))
  return target.evaluate((el, fv) => {
    const s = getComputedStyle(el)
    return {
      fv,
      outlineStyle: s.outlineStyle,
      outlineWidth: s.outlineWidth,
      outlineOffset: s.outlineOffset,
      outlineColor: s.outlineColor,
      boxShadow: s.boxShadow,
    }
  }, fv)
}

/**
 * Give keyboard modality to `focusable`: Tab where the engine's Tab reaches it, otherwise
 * (WebKit, non-text control) Shift then focus(), which still yields :focus-visible there.
 */
async function focusByKeyboard(
  page: Page,
  projectName: string,
  focusable: Locator,
  text: boolean,
): Promise<void> {
  if (projectName === 'webkit' && !text) {
    await page.keyboard.press('Shift')
    await focusable.focus()
    return
  }
  await tabTo(page, () => focusable.evaluate((el) => el === document.activeElement), 150)
}

/**
 * Tab from the top would scroll the page back up and unmount the scroll-to-top button
 * (it renders only past 500px), so start from the last footer link, its predecessor in tab order.
 */
async function startAtPageEnd(page: Page): Promise<void> {
  await page.locator('footer a').last().focus()
}

async function openTarget(page: Page, target: FocusTarget): Promise<void> {
  await getOnly(page)
  await page.setViewportSize(DESKTOP)
  await target.setup?.(page)
  await page.goto(target.route)
  await page.waitForLoadState('networkidle')
  if (target.scrollToBottom) {
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight }))
    await expect(target.locate(page)).toBeVisible()
    await startAtPageEnd(page)
  }
}

async function expectRingOutline(page: Page, outline: Outline, rest: string): Promise<void> {
  expect(outline.fv, ':focus-visible matches').toBe(true)
  expect(outline.outlineStyle).toBe('solid')
  expect(outline.outlineWidth).toBe('2px')
  expect(outline.outlineOffset).toBe('2px')
  expect(outline.outlineColor).toBe(await resolveColor(page, 'var(--color-ring)'))
  expect(outline.boxShadow).toBe(rest)
}

test.describe('focus states: one outline per control type', () => {
  for (const target of FOCUS_TARGETS) {
    test(`${target.id}: keyboard focus shows the global ring outline`, async ({
      page,
      request,
    }, testInfo) => {
      if (target.needsDatabase) test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
      await openTarget(page, target)
      const focusable = (target.focusable ?? target.locate)(page)
      const outlined = target.locate(page)
      // The scorecard proxy only exists once its radio is focused, so rest comes from the radio's label.
      const restSource = target.id === 'scorecard-proxy' ? focusable.locator('xpath=ancestor::label') : outlined
      await expect(restSource).toBeVisible()
      const rest = await restSource.evaluate((el) => getComputedStyle(el).boxShadow)

      await focusByKeyboard(page, testInfo.project.name, focusable, target.text === true)
      await settleTransitions(page)
      await expect(outlined).toHaveCount(1)
      await expectRingOutline(page, await readOutline(outlined, focusable), rest)
      // A stretched card's link carries no outline of its own: the card draws it (D-04).
      if (target.id === 'card-link') {
        expect(await focusable.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
      }
    })
  }

  test('every id in the plan table has a case', () => {
    // The 23 plan-table ids, with the pagination link split into its three kinds.
    expect(FOCUS_TARGETS.map((target) => target.id)).toHaveLength(25)
    expect(new Set(FOCUS_TARGETS.map((target) => target.id)).size).toBe(FOCUS_TARGETS.length)
  })

  for (const target of STRETCHED_CARD_ROUTES) {
    test(`a stretched card draws the focus outline around the whole card (${target.route})`, async ({
      page,
      request,
    }, testInfo) => {
      if (target.db) test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
      await getOnly(page)
      await page.setViewportSize(DESKTOP)
      let route = target.route
      if (route === 'category') {
        // /blog has no category links inside <main>; the footer's link is the stable entry.
        await page.goto('/blog')
        await page.waitForLoadState('networkidle')
        route = (await page.locator('a[href^="/blog/category/"]').first().getAttribute('href')) ?? ''
        expect(route).toMatch(/^\/blog\/category\//)
      }
      await page.goto(route)
      await page.waitForLoadState('networkidle')
      const link = page.locator('main a[data-card-link]').first()
      const card = link.locator('xpath=ancestor::*[@data-slot="card"][1]')
      await focusByKeyboard(page, testInfo.project.name, link, false)
      await settleTransitions(page)
      const state = await card.evaluate((el) => {
        const s = getComputedStyle(el)
        return {
          style: s.outlineStyle,
          width: s.outlineWidth,
          offset: s.outlineOffset,
          color: s.outlineColor,
          radius: s.borderTopLeftRadius,
        }
      })
      expect(state.style).toBe('solid')
      expect(state.width).toBe('2px')
      expect(state.offset).toBe('2px')
      expect(state.color).toBe(await resolveColor(page, 'var(--color-ring)'))
      expect(state.radius).toBe('14px')
      expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
      // No link wraps a card any more.
      await expect(page.locator('main a:has([data-slot="card"])')).toHaveCount(0)
    })
  }

  test('the pagination probe carries the shipped class strings', async ({ page }, testInfo) => {
    await getOnly(page)
    await routePaginationProbe(page)
    await page.goto(PAGINATION_PROBE)
    for (const kind of PAGINATION_KINDS) {
      await expect(paginationLink(page, kind)).toHaveCount(1)
      expect(await paginationLink(page, kind).getAttribute('class')).toBe(paginationLinkClass(kind))
    }
    expect(await page.locator('script').count()).toBe(0)
    expect(await page.locator('link[rel="stylesheet"]').count()).toBeGreaterThan(0)
    // The global outline applying proves the production stylesheet loaded on the probe.
    await focusByKeyboard(page, testInfo.project.name, paginationLink(page, 'step'), false)
    await settleTransitions(page)
    const outline = await readOutline(paginationLink(page, 'step'))
    expect(outline.outlineStyle).toBe('solid')
    expect(outline.outlineWidth).toBe('2px')
  })
})

test.describe('focus states: carve-outs', () => {
  test('skip link shows the ring, then main#main-content takes focus with no outline', async ({
    page,
  }, testInfo) => {
    await getOnly(page)
    await page.setViewportSize(DESKTOP)
    await page.goto('/about')
    await page.waitForLoadState('networkidle')
    const skip = page.getByRole('link', { name: /skip to content/i })
    await focusByKeyboard(page, testInfo.project.name, skip, false)
    await settleTransitions(page)
    const outline = await readOutline(skip)
    expect(outline.fv).toBe(true)
    expect(outline.outlineStyle).toBe('solid')
    expect(outline.outlineWidth).toBe('2px')

    await page.keyboard.press('Enter')
    const main = page.locator('main#main-content')
    await expect.poll(() => main.evaluate((el) => el === document.activeElement)).toBe(true)
    await settleTransitions(page)
    // Without :focus-visible the outline is none anyway, and the carve-out would go untested.
    const state = await main.evaluate((el) => ({
      fv: el.matches(':focus-visible'),
      outlineStyle: getComputedStyle(el).outlineStyle,
    }))
    expect(state.fv, ':focus-visible matches on main').toBe(true)
    expect(state.outlineStyle).toBe('none')
  })

  test('a [data-focus-target] element focused from the keyboard has no outline', async ({
    page,
  }) => {
    await getOnly(page)
    await page.setViewportSize(DESKTOP)
    await page.goto('/contact')
    await page.waitForLoadState('networkidle')
    await page.locator('#name').focus()
    await page.keyboard.press('Shift')
    const region = page.locator('form').first()
    await region.evaluate((el) => {
      el.setAttribute('tabindex', '-1')
      el.setAttribute('data-focus-target', '')
    })
    await region.focus()
    await settleTransitions(page)
    const state = await region.evaluate((el) => ({
      fv: el.matches(':focus-visible'),
      outlineStyle: getComputedStyle(el).outlineStyle,
    }))
    expect(state.fv, ':focus-visible matches').toBe(true)
    expect(state.outlineStyle).toBe('none')
  })
})

test.describe('focus states: forced colors', () => {
  const FORCED = FOCUS_TARGETS.filter((target) =>
    ['cta-primary', 'input', 'scorecard-proxy', 'card-link'].includes(target.id),
  )
  for (const target of FORCED) {
    test(`${target.id} keeps a solid 2px outline under forced colours`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ forcedColors: 'active' })
      await openTarget(page, target)
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
      const focusable = (target.focusable ?? target.locate)(page)
      await focusByKeyboard(page, testInfo.project.name, focusable, target.text === true)
      await settleTransitions(page)
      const outline = await readOutline(target.locate(page), focusable)
      expect(outline.fv, ':focus-visible matches').toBe(true)
      expect(outline.outlineStyle).toBe('solid')
      expect(outline.outlineWidth).toBe('2px')
    })
  }

  test('résumé Preview PDF keeps its state readable under forced colours (HDR-02, D-05)', async ({
    page,
  }, testInfo) => {
    await getOnly(page)
    await page.setViewportSize(DESKTOP)
    await page.emulateMedia({ forcedColors: 'active' })
    await page.goto('/resume')
    await page.waitForLoadState('networkidle')
    await settleTransitions(page)
    const main = page.locator('main')
    const closed = main.getByRole('button', { name: 'Preview PDF' })
    await focusByKeyboard(page, testInfo.project.name, closed, false)
    await page.keyboard.press('Enter')

    const opened = main.getByRole('button', { name: 'Hide preview' })
    await expect(opened).toHaveAttribute('aria-expanded', 'true')
    await settleTransitions(page)
    const outline = await readOutline(opened)
    expect(outline.fv, ':focus-visible matches').toBe(true)
    expect(outline.outlineStyle).toBe('solid')
    expect(outline.outlineWidth).toBe('2px')
    await expect(page.locator('#resume-pdf-preview [data-resume-preview]')).toHaveCount(1)

    await page.keyboard.press('Enter')
    const reclosed = main.getByRole('button', { name: 'Preview PDF' })
    await expect(reclosed).toHaveAttribute('aria-expanded', 'false')
  })
})
