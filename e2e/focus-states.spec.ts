import { expect, test, type Locator, type Page } from '@playwright/test'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly, settleTransitions } from './_helpers/settle'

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
}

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
    locate: (page) => page.locator('main a[href^="/projects/"]').first(),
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
  {
    id: 'page-link',
    route: '/blog',
    needsDatabase: true,
    locate: (page) => page.locator('nav[aria-label="Blog pages"] a').first(),
  },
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

/** The resolved colour of a CSS expression, read through a throwaway probe element. */
async function resolveColor(page: Page, expression: string): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement('i')
    probe.style.color = value
    document.body.append(probe)
    const resolved = getComputedStyle(probe).color
    probe.remove()
    return resolved
  }, expression)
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

/** Tab until `isTarget` holds for the active element; bounded so a missing stop fails loudly. */
async function tabTo(page: Page, isTarget: () => Promise<boolean>, limit = 150): Promise<void> {
  for (let presses = 0; presses < limit; presses += 1) {
    if (await isTarget()) return
    await page.keyboard.press('Tab')
  }
  expect(await isTarget(), `focus reached the target within ${limit} Tab presses`).toBe(true)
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
  await tabTo(page, () => focusable.evaluate((el) => el === document.activeElement))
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
      if (target.id === 'page-link') {
        test.skip(
          (await target.locate(page).count()) === 0,
          'pagination renders only above one page of posts (BLOG_PAGE_SIZE); the seeded set fits on one',
        )
      }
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
    })
  }

  test('every id in the plan table has a case', () => {
    expect(FOCUS_TARGETS.map((target) => target.id)).toHaveLength(23)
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
    expect((await main.evaluate((el) => getComputedStyle(el).outlineStyle))).toBe('none')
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
    ['cta-primary', 'input', 'scorecard-proxy'].includes(target.id),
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
})
