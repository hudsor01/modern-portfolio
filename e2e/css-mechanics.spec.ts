import { expect, type Page, test } from '@playwright/test'
import { getOnly, settlePage } from './_helpers/settle'
import { servedCss } from './_helpers/served-css'

/**
 * MECH-02: custom CSS runs on Tailwind's breakpoints (@variant sm/md/lg = 40/48/64rem)
 * and exact rem units. Proves, in every engine, that rem and px media queries agree at
 * each boundary, that the custom-CSS blocks switch at the same widths as before, that
 * the exact rem tokens resolve to whole pixels, and that the built CSS carries no px
 * media query. /privacy is DB-free; probes are appended to <main> and removed after
 * measuring. Only GET and HEAD are allowed through.
 */

const BREAKPOINTS: [string, number][] = [
  ['40rem', 640],
  ['48rem', 768],
  ['64rem', 1024],
]

/** Classes SCALE-01 deleted; none may appear in any selector of the served CSS. */
const DELETED_CLASSES = [
  'heading-page',
  'text-body',
  'text-body-lg',
  'text-body-sm',
  'typography-h1',
  'typography-h2',
  'typography-h3',
  'typography-h4',
]

/**
 * `.name` anywhere in the CSS as a whole class: not `.name-xs`, and not an escaped dot
 * inside another class name (`.w-1\.name`).
 */
function deletedSelector(name: string): RegExp {
  return new RegExp(`(?<!\\\\)\\.${name}(?![\\w-])`)
}

async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 })
  await page.goto('/privacy')
  await page.waitForLoadState('networkidle')
}

/** Computed value of `property` on a probe `<div>` with the given class and inline style. */
async function probe(
  page: Page,
  property: 'paddingLeft' | 'fontSize' | 'marginTop',
  options: { className?: string; style?: string }
): Promise<string> {
  return page.evaluate(
    ({ property, className, style }) => {
      const el = document.createElement('div')
      el.className = className ?? ''
      el.style.cssText = style ?? ''
      el.textContent = 'x'
      document.querySelector('main')?.appendChild(el)
      const value = getComputedStyle(el)[property]
      el.remove()
      return value
    },
    { property, className: options.className, style: options.style }
  )
}

test.describe('css mechanics', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/*', (route) =>
      route.request().method() === 'GET' || route.request().method() === 'HEAD'
        ? route.continue()
        : route.abort()
    )
  })

  test('rem and px breakpoints agree', async ({ page }) => {
    await page.goto('/privacy')
    for (const [rem, px] of BREAKPOINTS) {
      for (const width of [px - 1, px]) {
        await page.setViewportSize({ width, height: 800 })
        const result = await page.evaluate(
          ([remQuery, pxQuery]) => ({
            rem: window.matchMedia(`(min-width: ${remQuery})`).matches,
            px: window.matchMedia(`(min-width: ${pxQuery}px)`).matches,
          }),
          [rem, String(px)]
        )
        expect(result.rem, `${rem} at ${width}px`).toBe(width >= px)
        expect(result.px, `${px}px at ${width}px`).toBe(width >= px)
        expect(result.rem).toBe(result.px)
      }
    }
  })

  test('custom-CSS breakpoints switch at the same widths', async ({ page }) => {
    await open(page, 639)
    const padding = async (width: number) => {
      await page.setViewportSize({ width, height: 800 })
      return probe(page, 'paddingLeft', { className: 'portfolio-container' })
    }
    expect(await padding(639)).toBe('14px')
    expect(await padding(640)).toBe('21px')
    expect(await padding(1023)).toBe('21px')
    expect(await padding(1024)).toBe('28px')

  })

  test('the legacy heading/body classes are gone and the base h1 balances', async ({ page }) => {
    await open(page, 1280)
    const css = await servedCss(page)
    for (const name of DELETED_CLASSES) {
      expect(css, `.${name} selector`).not.toMatch(deletedSelector(name))
    }
    expect(css).toMatch(/(^|[},])h1\{[^}]*text-wrap:balance/)
  })

  test('the deleted-selector match finds a class wherever a selector can hold it', () => {
    // Minified at-rule nesting (the deleted `@variant md` blocks), descendant and
    // compound selectors, selector lists and pseudo-classes.
    const planted = [
      '@media (width>=48rem){.heading-page{font-size:1px}}',
      '@layer components{.typography-h2{font-size:1px}}',
      '.prose>.text-body{color:red}',
      '.x .text-body-lg:first-child{color:red}',
      'a,.text-body-sm{color:red}',
      '.typography-h4.x{color:red}',
      'a.typography-h1{color:red}',
    ]
    for (const css of planted) {
      expect(DELETED_CLASSES.some((name) => deletedSelector(name).test(css)), css).toBe(true)
    }
    for (const css of [
      '.text-body-xs{color:red}',
      '.my-heading-page{color:red}',
      '.w-1\\.text-body{color:red}',
    ]) {
      expect(DELETED_CLASSES.some((name) => deletedSelector(name).test(css)), css).toBe(false)
    }
  })

  test('exact rem tokens resolve to whole pixels', async ({ page }) => {
    await open(page, 1280)
    const expected: [string, string][] = [
      ['--chart-height-sm', '250px'],
      ['--chart-height-md', '350px'],
      ['--chart-height-lg', '400px'],
      ['--chart-height-xl', '450px'],
      ['--hover-lift-offset', '-2px'],
      ['--fade-in-up-offset', '20px'],
    ]
    for (const [token, pixels] of expected) {
      expect(await probe(page, 'marginTop', { style: `margin-top: var(${token})` }), token).toBe(
        pixels
      )
    }
  })

  test('built CSS has no px media query', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'stylesheet bytes are engine independent')
    await open(page, 1280)
    const css = await servedCss(page)
    expect(css).not.toMatch(/@media[^{]*?\d(?:\.\d+)?px/)
  })

  test('root font size is 14px', async ({ page }) => {
    await page.goto('/privacy')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
      '14px'
    )
  })

  test('next/font fallback faces are loaded and wired into the variables', async ({ page }) => {
    await page.goto('/privacy')
    await page.evaluate(() => document.fonts.ready)
    const result = await page.evaluate(() => {
      const strip = (value: string) => value.replace(/["']/g, '').trim()
      const families = [...document.fonts].map((face) => strip(face.family))
      const style = getComputedStyle(document.documentElement)
      return {
        families,
        variables: [
          strip(style.getPropertyValue('--font-playfair')),
          strip(style.getPropertyValue('--font-spline')),
          strip(style.getPropertyValue('--font-roboto-mono')),
        ],
      }
    })
    const fallbacks = ['Playfair Display Fallback', 'Spline Sans Fallback', 'Roboto Mono Fallback']
    for (const fallback of fallbacks) expect(result.families, fallback).toContain(fallback)
    result.variables.forEach((value, i) => {
      expect(value.endsWith(fallbacks[i] as string), `${value} ends with ${fallbacks[i]}`).toBe(true)
    })
  })

  test('served CSS carries one metric-adjusted fallback face per font and swaps the real faces', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'stylesheet bytes are engine independent')
    await page.goto('/privacy')
    const css = await servedCss(page)
    const blocks = css.match(/@font-face\s*\{[^}]*\}/g) ?? []
    for (const family of ['Playfair Display', 'Spline Sans', 'Roboto Mono']) {
      const fallback = blocks.filter((b) =>
        new RegExp(`font-family:\\s*["']?${family} Fallback["']?\\s*;`).test(b)
      )
      expect(fallback, `${family} Fallback faces`).toHaveLength(1)
      const face = fallback[0] as string
      expect(face).toMatch(/src:\s*local\(/)
      expect(face).toMatch(/size-adjust:\s*[\d.]+%/)
      expect(face).toMatch(/ascent-override:\s*[\d.]+%/)
      expect(face).toMatch(/descent-override:\s*[\d.]+%/)
      expect(face).toMatch(/line-gap-override:\s*[\d.]+%/)
      const real = blocks.filter((b) => new RegExp(`font-family:\\s*["']?${family}["']?\\s*;`).test(b))
      expect(real.length, `${family} real faces`).toBeGreaterThan(0)
      for (const b of real) expect(b).toMatch(/font-display:\s*swap/)
    }
    for (const token of ['touch-target', 'input-height', 'button-height'])
      expect(css).not.toContain(`--size-${token}`)
  })

  /**
   * STATE-02 / D-B2: backdrop-filter is for the header only. Hover and tooltip states
   * are included because those were the blurred non-header surfaces (project-card
   * badge, Recharts tooltip).
   */
  test('backdrop-filter is on the header only', async ({ page }, testInfo) => {
    await getOnly(page)
    const canHover = testInfo.project.name !== 'mobile-chrome'

    const filtered = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('*')]
          .filter((el) => {
            const value = getComputedStyle(el).backdropFilter
            return value !== 'none' && value !== ''
          })
          .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`)
      )

    const stops: Array<{ url: string; width: number }> = [
      { url: '/', width: 1440 },
      { url: '/', width: 390 },
      { url: '/projects', width: 1440 },
      { url: '/projects', width: 390 },
      { url: '/projects/lead-attribution', width: 1440 },
    ]
    for (const { url, width } of stops) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(url)
      await settlePage(page)

      // Hover steps need a pointer: mobile-chrome has none.
      if (canHover && width === 1440 && url === '/projects') {
        await page.locator('a[href^="/projects/"] [data-slot="card"]').first().hover()
      }
      if (canHover && width === 1440 && url === '/projects/lead-attribution') {
        // Recharts re-mounts its sectors while the entrance animation runs, so re-resolve the
        // locator on every attempt instead of holding a handle that detaches mid-scroll.
        await expect(async () => {
          const pie = page.locator('.recharts-pie-sector').first()
          await pie.scrollIntoViewIfNeeded({ timeout: 2000 })
          await pie.hover({ timeout: 2000 })
          // Two charts mount a tooltip wrapper; the hovered one is the one with content.
          await expect(
            page.locator('.recharts-tooltip-wrapper').filter({ hasText: /\S/ }).first()
          ).toBeVisible({ timeout: 1000 })
        }).toPass({ timeout: 15000 })
      }

      expect(await filtered(), `${url} at ${width}px`).toEqual(['header'])

      if (width === 390) {
        await page.getByRole('button', { name: 'Open menu' }).click()
        const menu = page.locator('#mobile-menu')
        await expect(menu).toBeVisible()
        expect(await menu.evaluate((el) => getComputedStyle(el).backdropFilter)).toBe('none')
        expect(await filtered(), `${url} at ${width}px, menu open`).toEqual(['header'])
      }
    }
  })
})
