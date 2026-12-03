import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { getOnly, settleTransitions } from './_helpers/settle'
import { servedCss } from './_helpers/served-css'
import { tabTo } from './_helpers/tab-to'

/**
 * MECH-01 behaviour parity: replacing every all-property transition with an explicit
 * list must leave hover, focus and answering animating what they animated before.
 * Transitions are observed through `transitionrun` events on the element itself (not
 * getAnimations(), so one that finishes before the poll is still seen). Hover cases skip
 * mobile-chrome: (hover: hover) is false there, so hover utilities never apply. Nothing
 * is submitted: the file-level beforeEach aborts every request that is not a GET or HEAD
 * before any test navigates.
 */

const ALL = 'all'

/** Scan sentinel: a literal utility in e2e/, which Tailwind must never generate. */
const E2E_SCAN_SENTINEL = 'order-[986]'
const DESKTOP = { width: 1440, height: 900 }

/** `--control-transition-property` as serialised in computed style. */
const CONTROL_LIST =
  'color, background-color, border-color, border-radius, outline-color, outline-width, outline-offset, text-decoration-color, text-decoration-thickness, fill, stroke, opacity, box-shadow, transform, translate, scale, rotate'

const RADIUS_LONGHANDS = [
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
]

interface Recording extends Element {
  __transitions?: string[]
  __recording?: boolean
}

/** Start (or restart) recording the properties of transitions that start on `target`. */
async function record(target: Locator): Promise<void> {
  await target.evaluate((el) => {
    const node = el as Recording
    node.__transitions = []
    if (node.__recording) return
    node.__recording = true
    node.addEventListener('transitionrun', (event) => {
      if (event.target === node) node.__transitions?.push((event as TransitionEvent).propertyName)
    })
  })
}

async function recorded(target: Locator): Promise<string[]> {
  return target.evaluate((el) => [...((el as Recording).__transitions ?? [])])
}

async function expectRecorded(target: Locator, properties: string[]): Promise<void> {
  await expect.poll(() => recorded(target)).toEqual(expect.arrayContaining(properties))
}

function skipMobile(projectName: string): void {
  test.skip(projectName === 'mobile-chrome', '(hover: hover) is false on the touch device')
}

/** Desktop viewport, then the route, loaded until the network is idle. */
async function openDesktop(page: Page, route: string): Promise<void> {
  await page.setViewportSize(DESKTOP)
  await page.goto(route)
  await page.waitForLoadState('networkidle')
}

/** Hover the first card on `route` and expect it to ease lift, shadow and border. */
async function expectCardHoverEases(page: Page, route: string): Promise<void> {
  await openDesktop(page, route)
  const card = page.locator('article').first()
  await record(card)
  await card.hover()
  await expectRecorded(card, ['transform', 'box-shadow', 'border-top-color'])
}

/** The first inactive main-nav link on /privacy, with its transitions being recorded. */
async function recordedNavLink(page: Page): Promise<Locator> {
  await openDesktop(page, '/privacy')
  const link = page.getByTestId('main-nav-list').locator('a:not([aria-current])').first()
  await record(link)
  return link
}

/** The per-test request guard; the scorecard test reads its server-action count. */
let requests: Awaited<ReturnType<typeof getOnly>>

test.beforeEach(async ({ page }) => {
  requests = await getOnly(page)
})

// Whole-card links lift through the shared .hover-lift rule (transform), not a per-site
// translate utility (Phase 24, D-05).
test.describe('transitions: hover cards', () => {
  test.beforeEach(({}, testInfo) => skipMobile(testInfo.project.name))

  test('a project card eases lift, shadow and border on hover', async ({ page }) => {
    await expectCardHoverEases(page, '/projects')
  })

  test('a tool card eases lift, shadow and border on hover', async ({ page }) => {
    await expectCardHoverEases(page, '/tools')
  })

  test('a main-nav link eases its hover fill and colour like a button', async ({ page }) => {
    const link = await recordedNavLink(page)
    await link.hover()
    await expectRecorded(link, ['background-color', 'color'])
    await settleTransitions(page)
    expect([...new Set(await recorded(link))].sort()).toEqual(['background-color', 'color'])
  })
})

test.describe('transitions: scorecard bar', () => {
  test('answering again eases the pillar bar width', async ({ page }) => {
    await page.goto('/tools/revops-maturity-scorecard')
    await page.waitForLoadState('networkidle')
    const option = (value: number) =>
      page.locator('fieldset').first().getByRole('radiogroup').first().locator('label').nth(value - 1)
    await option(2).click()
    const bar = page.locator('div.h-2.w-full.rounded-full.bg-muted > div').first()
    await expect(bar).toBeVisible()
    await record(bar)
    await option(4).click()
    await expectRecorded(bar, ['width'])
    expect(requests.serverActions).toBe(0)
  })
})

test.describe('transitions: control rules', () => {
  test('hover-lift probe carries the control list, 0.3s and the card easing', async ({
    page,
  }, testInfo) => {
    await page.goto('/privacy')
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.className = 'hover-lift'
      probe.dataset.probe = 'hover-lift'
      probe.style.width = '200px'
      probe.style.height = '80px'
      document.querySelector('main')?.append(probe)
    })
    const hoverLift = page.locator('[data-probe="hover-lift"]')
    const style = await hoverLift.evaluate((el) => {
      const computed = getComputedStyle(el)
      return {
        property: computed.transitionProperty,
        duration: computed.transitionDuration,
        timing: computed.transitionTimingFunction,
      }
    })
    expect(style).toEqual({
      property: CONTROL_LIST,
      duration: '0.3s',
      timing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    })
    if (testInfo.project.name !== 'mobile-chrome') {
      await record(hoverLift)
      await hoverLift.hover()
      await expectRecorded(hoverLift, ['transform', 'box-shadow'])
    }
    await page.evaluate(() => {
      for (const probe of document.querySelectorAll('[data-probe]')) probe.remove()
    })
  })

  test('the contact name field eases its focus border and outline offset, the submit button its outline offset', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-chrome', 'no keyboard Tab model on the touch device')
    await openDesktop(page, '/contact')

    const name = page.locator('#name')
    await record(name)
    await tabTo(page, () => name.evaluate((el) => el === document.activeElement))
    await expectRecorded(name, ['border-top-color', 'outline-offset'])
    const style = await name.evaluate((el) => {
      const computed = getComputedStyle(el)
      return { property: computed.transitionProperty, timing: computed.transitionTimingFunction }
    })
    expect(style).toEqual({ property: CONTROL_LIST, timing: 'cubic-bezier(0, 0, 0.2, 1)' })

    // WebKit's Tab skips buttons and links, so the button leg runs where Tab reaches them.
    if (testInfo.project.name === 'webkit') return
    const submit = page.locator('form button[type="submit"]')
    await record(submit)
    const widthBefore = await submit.evaluate((el) => getComputedStyle(el).outlineWidth)
    await tabTo(page, () => submit.evaluate((el) => el === document.activeElement))
    await expectRecorded(submit, ['outline-offset'])
    await settleTransitions(page)
    const widthAfter = await submit.evaluate((el) => getComputedStyle(el).outlineWidth)
    const seen = await recorded(submit)
    expect(seen.includes('outline-width')).toBe(widthBefore !== widthAfter)
  })
})

test.describe('transitions: anchors match buttons (25.1)', () => {
  const triple = (el: Element) => {
    const style = getComputedStyle(el)
    return JSON.stringify({
      property: style.transitionProperty,
      duration: style.transitionDuration,
      timing: style.transitionTimingFunction,
    })
  }
  const BUTTON_TRIPLE = JSON.stringify({
    property: CONTROL_LIST,
    duration: '0.3s',
    timing: 'cubic-bezier(0, 0, 0.2, 1)',
  })

  for (const route of ['/', '/blog', '/projects/revenue-kpi']) {
    test(`every anchor computes the button transition on ${route}`, async ({ page }) => {
      await openDesktop(page, route)
      expect(await page.locator('button').first().evaluate(triple)).toBe(BUTTON_TRIPLE)
      const anchors = await page.locator('a:not(.hover-lift)').evaluateAll((els) =>
        els.map((el) => {
          const style = getComputedStyle(el)
          return JSON.stringify({
            property: style.transitionProperty,
            duration: style.transitionDuration,
            timing: style.transitionTimingFunction,
          })
        })
      )
      expect(anchors.length).toBeGreaterThan(0)
      expect([...new Set(anchors)]).toEqual([BUTTON_TRIPLE])
      if (route === '/') {
        await expect(page.locator('[data-testid="main-nav-list"] a').first()).toBeAttached()
        await expect(page.locator('a[data-slot="button"]').first()).toBeAttached()
        await expect(page.locator('footer a').first()).toBeAttached()
      }
      if (route === '/projects/revenue-kpi') {
        expect(await page.getByTestId('back-button').evaluate(triple)).toBe(BUTTON_TRIPLE)
      }
    })
  }

  test('the back button eases its hover nudge', async ({ page }, testInfo) => {
    skipMobile(testInfo.project.name)
    await openDesktop(page, '/projects/revenue-kpi')
    const back = page.getByTestId('back-button')
    await record(back)
    await back.hover()
    await expectRecorded(back, ['translate'])
  })

  test('a link eases its focus outline like a button', async ({ page }, testInfo) => {
    test.skip(
      !['chromium', 'firefox'].includes(testInfo.project.name),
      "WebKit's Tab skips links; the touch device has no keyboard Tab model"
    )
    const link = await recordedNavLink(page)
    const widthBefore = await link.evaluate((el) => getComputedStyle(el).outlineWidth)
    await tabTo(page, () => link.evaluate((el) => el === document.activeElement))
    await expectRecorded(link, ['outline-offset'])
    await settleTransitions(page)
    const widthAfter = await link.evaluate((el) => getComputedStyle(el).outlineWidth)
    expect((await recorded(link)).includes('outline-width')).toBe(widthBefore !== widthAfter)
  })

  test('a Button-styled link eases its fill on the button clock', async ({ page }, testInfo) => {
    skipMobile(testInfo.project.name)
    await openDesktop(page, '/')
    const cta = page.locator('main a[data-slot="button"][class*="hover:bg-"]').first()
    await record(cta)
    await cta.hover()
    await expectRecorded(cta, ['background-color'])
  })
})

test.describe('transitions: calculator Fix button', () => {
  async function openInvalid(page: Page): Promise<Locator> {
    await openDesktop(page, '/tools/pipeline-coverage-calculator')
    await page.getByLabel('Revenue target (this period)').fill('abc')
    await expect(page.getByText('to see your coverage.')).toBeVisible()
    return page
      .getByRole('region', { name: 'Your coverage' })
      .getByRole('button', { name: 'Revenue target' })
  }

  test('carries the control list and eases its underline on hover', async ({ page }, testInfo) => {
    const fix = await openInvalid(page)
    const style = await fix.evaluate((el) => {
      const computed = getComputedStyle(el)
      return { property: computed.transitionProperty, duration: computed.transitionDuration }
    })
    expect(style).toEqual({ property: CONTROL_LIST, duration: '0.3s' })
    skipMobile(testInfo.project.name)
    await record(fix)
    await fix.hover()
    await expectRecorded(fix, ['text-decoration-thickness', 'color'])
  })

  test('eases its border radius and focus ring on keyboard focus', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'chromium' && testInfo.project.name !== 'firefox',
      "WebKit's Tab skips buttons; the touch device has no keyboard Tab model"
    )
    const fix = await openInvalid(page)
    await record(fix)
    await page.getByLabel('Revenue target (this period)').focus()
    await tabTo(page, () => fix.evaluate((el) => el === document.activeElement), 40)
    await expectRecorded(fix, [...RADIUS_LONGHANDS, 'outline-offset'])
  })
})

test.describe('transitions: built CSS', () => {
  test('ships no all-property transition, no dead tokens and one control list', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'the stylesheet is the same in every engine')
    await page.goto('/privacy')
    const css = await servedCss(page)
    // `all` as any item of a transition or transition-property value, first or not.
    expect(css).not.toMatch(
      new RegExp(`transition(?:-property)?:[^;}]*?(?<![\\w-])${ALL}(?![\\w-])`)
    )
    // Tailwind scans production src only. Two sentinel utilities sit where it must not
    // look: `order-[987]` in src/app/__tests__/tailwind-sources.test.ts and
    // E2E_SCAN_SENTINEL here (e2e/). Checking the declaration, not the selector, is immune
    // to selector escaping and to the minifier merging rules that share declarations.
    expect(readFileSync(fileURLToPath(import.meta.url), 'utf8')).toContain(`'${E2E_SCAN_SENTINEL}'`)
    expect(css).not.toMatch(/order:\s*(?:986|987)\b/)
    expect(css).not.toMatch(/--transition-(?:fast|base|slow|spring)\s*:/)
    expect(css.match(/--control-transition-property\s*:/g)).toHaveLength(1)
  })
})
