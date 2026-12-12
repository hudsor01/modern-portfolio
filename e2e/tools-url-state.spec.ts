import { expect, type Page, test } from '@playwright/test'
import { guardRequests, openWatched, openWithoutJs } from './_helpers/hydration'

/**
 * TOOL-04: both tools seed their inputs from the URL and write them back. The URL reads
 * sit inside TabStateBoundary because the tool pages are force-static: the prerender
 * cannot know the query, so a deep link's first browser render must match the default
 * HTML (no React #418) before the live tree takes over. A parameterised URL keeps the
 * bare canonical, without JavaScript it shows the default state and no Copy link, edits
 * replace the URL (no history entries), and invalid values fall back to defaults and
 * leave the URL. GET-only: guardRequests aborts every non-GET.
 */

const CALC = '/tools/pipeline-coverage-calculator'
const CARD = '/tools/revops-maturity-scorecard'
const CALC_DEEP = `${CALC}?target=2500000&win=40&deal=50000&pipe=3000000&qual=80&safety=0`
const AUD_20 = '2222111155553333'
const CARD_DEEP = `${CARD}?a=${AUD_20}`
const AUD_20_BLURB =
  'Core motions are documented and mostly followed, but Data is still Ad-hoc, and that caps everything built on it.'

const HYDRATION_ONLY = 'hydration is engine-independent; runs once'

/** Waits for the boundary swap so input happens on the live tree. */
async function open(page: Page, url: string) {
  await guardRequests(page)
  await page.goto(url)
  await page.waitForLoadState('networkidle')
}

async function expectCanonical(page: Page, path: string) {
  const href = await page.locator('link[rel="canonical"]').getAttribute('href')
  expect(href).toMatch(new RegExp(`${path}$`))
  expect(href).not.toContain('?')
}

const target = (page: Page) => page.getByLabel('Revenue target (this period)')
const win = (page: Page) => page.getByLabel('Win rate')
const answered = (page: Page, text: string) =>
  expect(page.getByRole('region', { name: 'Your result' })).toContainText(text)

test.describe('pipeline coverage calculator URL state', () => {
  test('a deep link fills every field and keeps the bare canonical', async ({ page }) => {
    await open(page, CALC_DEEP)
    await expect(target(page)).toHaveValue('2,500,000')
    await expect(win(page)).toHaveValue('40')
    await expect(page.getByLabel('Average deal size (optional)')).toHaveValue('50,000')
    await expect(page.getByLabel('Open pipeline today (optional)')).toHaveValue('3,000,000')
    await expect(page.getByLabel('% truly qualified')).toHaveValue('80')
    await expect(page.getByLabel('Safety margin')).toHaveValue('0')
    await expect(page.getByRole('region', { name: 'Your coverage' })).toContainText('2.5×')
    await expectCanonical(page, CALC)
  })

  test('invalid, unknown and out-of-range params fall back and leave the URL', async ({
    page,
  }) => {
    await open(page, `${CALC}?target=abc&win=150&qual=-5&foo=bar`)
    await expect(target(page)).toHaveValue('1,000,000')
    await expect(win(page)).toHaveValue('25')
    await expect(page.getByLabel('% truly qualified')).toHaveValue('100')
    await expect(page.locator('main [role="alert"]')).toHaveCount(0)
    await expect
      .poll(() => {
        const url = new URL(page.url())
        return ['target', 'win', 'qual'].some((k) => url.searchParams.has(k))
      })
      .toBe(false)
    expect(page.url()).toContain('foo=bar')
  })

  test('a shorthand value is normalised in the field and the URL', async ({ page }) => {
    await open(page, `${CALC}?target=2.5m`)
    await expect(target(page)).toHaveValue('2,500,000')
    await expect.poll(() => page.url()).toContain('target=2500000')
  })

  test('edits replace the URL, survive a reload and drop an invalid field', async ({ page }) => {
    await open(page, CALC)
    const before = await page.evaluate(() => history.length)
    await target(page).fill('3000000')
    await win(page).fill('40')
    await expect.poll(() => page.url()).toContain('target=3000000')
    await expect.poll(() => page.url()).toContain('win=40')
    expect(await page.evaluate(() => history.length)).toBe(before)

    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(target(page)).toHaveValue('3,000,000')
    await expect(win(page)).toHaveValue('40')

    await target(page).fill('')
    await expect.poll(() => page.url()).not.toContain('target=')
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(target(page)).toHaveValue('1,000,000')
  })
})

test.describe('revops maturity scorecard URL state', () => {
  test('a deep link restores every answer and keeps the bare canonical', async ({ page }) => {
    await open(page, CARD_DEEP)
    const result = page.getByRole('region', { name: 'Your result' })
    await expect(result).toContainText('16 of 16 answered')
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(16)
    await expect(result).toContainText('3')
    await expect(result).toContainText('Defined')
    await expect(result).toContainText(AUD_20_BLURB)
    await expectCanonical(page, CARD)
  })

  test('partial and invalid codes fall back', async ({ page }) => {
    await open(page, `${CARD}?a=3---------------`)
    await answered(page, '1 of 16 answered')

    await open(page, `${CARD}?a=33`)
    await answered(page, '0 of 16 answered')
    await expect.poll(() => new URL(page.url()).searchParams.has('a')).toBe(false)

    await open(page, `${CARD}?a=7333333333333333`)
    await answered(page, '15 of 16 answered')
  })

  test('answers replace the URL, survive a reload and Reset clears the param', async ({
    page,
  }) => {
    await open(page, CARD)
    const before = await page.evaluate(() => history.length)
    const radiogroups = page.getByRole('radiogroup')
    await radiogroups.nth(0).locator('label').nth(1).click()
    await radiogroups.nth(1).locator('label').nth(2).click()
    await expect.poll(() => new URL(page.url()).searchParams.get('a')).toMatch(/^2-{0,3}3/)
    expect(await page.evaluate(() => history.length)).toBe(before)

    await page.reload()
    await page.waitForLoadState('networkidle')
    await answered(page, '2 of 16 answered')

    await page.getByRole('button', { name: 'Reset answers' }).click()
    await expect.poll(() => new URL(page.url()).searchParams.has('a')).toBe(false)
    await answered(page, '0 of 16 answered')
  })
})

test.describe('deep link hydration', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', HYDRATION_ONLY)
  })

  for (const width of [390, 1440]) {
    for (const [name, url] of [
      ['calculator', CALC_DEEP],
      ['scorecard', CARD_DEEP],
    ] as const) {
      test(`${name} deep link at ${width}px: no page error, CLS < 0.1`, async ({
        page,
        baseURL,
      }, testInfo) => {
        const watch = await openWatched(page, baseURL, width, url)
        const cls = await watch.cls()
        testInfo.annotations.push({ type: 'cls', description: String(cls) })
        expect(watch.errors).toEqual([])
        expect(cls).toBeLessThan(0.1)
      })
    }
  }

  test('without JavaScript a parameterised URL shows the defaults and no Copy link', async ({
    browser,
  }) => {
    const calc = await openWithoutJs(browser, CALC_DEEP)
    await expect(target(calc.page)).toHaveValue('1,000,000')
    await expect(win(calc.page)).toHaveValue('25')
    await expect(calc.page.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
    await calc.close()

    const card = await openWithoutJs(browser, CARD_DEEP)
    await expect(card.page.getByRole('region', { name: 'Your result' })).toContainText(
      '0 of 16 answered',
    )
    await expect(card.page.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
    await card.close()
  })
})

declare global {
  interface Window {
    __copied?: string
  }
}

const FAILED = "Couldn't copy the link. Copy it from the address bar instead."

/** Records writeText in window.__copied: WebKit and Firefox have no usable clipboard permission. */
async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          window.__copied = text
        },
      },
    })
  })
}

/** Opens a tool in a state where Copy link shows and the URL carries params. */
async function openShareable(page: Page, tool: 'calculator' | 'scorecard') {
  if (tool === 'calculator') {
    await open(page, CALC_DEEP)
    return
  }
  await open(page, CARD)
  await page.getByRole('radiogroup').nth(0).locator('label').nth(1).click()
  await expect.poll(() => new URL(page.url()).searchParams.has('a')).toBe(true)
}

test.describe('Copy link', () => {
  for (const tool of ['calculator', 'scorecard'] as const) {
    test(`${tool}: click copies the current URL and toasts`, async ({ page }) => {
      await stubClipboard(page)
      await openShareable(page, tool)
      await page.getByRole('button', { name: 'Copy link' }).click()
      await expect(page.getByText('Link copied')).toBeVisible()
      expect(await page.evaluate(() => window.__copied)).toBe(page.url())
    })

    test(`${tool}: Enter on the focused button copies too`, async ({ page }) => {
      await stubClipboard(page)
      await openShareable(page, tool)
      const button = page.getByRole('button', { name: 'Copy link' })
      await button.focus()
      await page.keyboard.press('Enter')
      await expect(page.getByText('Link copied')).toBeVisible()
      expect(await page.evaluate(() => window.__copied)).toBe(page.url())
    })

    test(`${tool}: a missing clipboard shows the failure toast`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
      })
      await openShareable(page, tool)
      await page.getByRole('button', { name: 'Copy link' }).click()
      await expect(page.getByText(FAILED)).toBeVisible()
    })

    test(`${tool}: outside every live region, label stable, 44px+ and inside its card at 320/390`, async ({
      page,
    }) => {
      await stubClipboard(page)
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 900 })
        await openShareable(page, tool)
        const button = page.getByRole('button', { name: 'Copy link' })
        expect(await button.evaluate((el) => el.closest('[aria-live]'))).toBeNull()
        const box = await button.boundingBox()
        expect(box?.height).toBeGreaterThanOrEqual(44)
        const card = await button.evaluate((el) => {
          const c = el.closest('[data-slot="card"], section, [role="region"]')
          const r = c?.getBoundingClientRect()
          return r ? { left: r.left, right: r.right } : null
        })
        expect(card).not.toBeNull()
        expect(box?.x).toBeGreaterThanOrEqual((card?.left ?? 0) - 0.5)
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((card?.right ?? 0) + 0.5)
        await button.click()
        await expect(page.getByText('Link copied')).toBeVisible()
        await expect(button).toHaveText('Copy link')
      }
    })
  }

  test('chromium: the real clipboard receives the URL', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'only desktop chromium grants clipboard permissions')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await openShareable(page, 'calculator')
    await page.getByRole('button', { name: 'Copy link' }).click()
    await expect(page.getByText('Link copied')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url())
  })
})
