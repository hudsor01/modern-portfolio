import { expect, type Page, test } from '@playwright/test'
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

    // class, token below 768, token from 768
    const cases: [string, string, string][] = [
      ['heading-page', '--font-size-5xl', '--font-size-7xl'],
      ['text-body', '--font-size-base', '--font-size-lg'],
      ['text-body-lg', '--font-size-lg', '--font-size-xl'],
      ['text-body-sm', '--font-size-sm', '--font-size-base'],
    ]
    for (const [className, below, from] of cases) {
      await page.setViewportSize({ width: 767, height: 800 })
      expect(
        await probe(page, 'fontSize', { className }),
        `${className} at 767`
      ).toBe(await probe(page, 'fontSize', { style: `font-size: var(${below})` }))
      await page.setViewportSize({ width: 768, height: 800 })
      expect(
        await probe(page, 'fontSize', { className }),
        `${className} at 768`
      ).toBe(await probe(page, 'fontSize', { style: `font-size: var(${from})` }))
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
})
