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
})
