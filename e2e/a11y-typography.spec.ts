import { expect, type Page, test } from '@playwright/test'
import { firstPostHref } from './_helpers/a11y-scan'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly, settlePage } from './_helpers/settle'

/**
 * A11Y-02: no rendered text below 12px on the 14 audited pages; Featured badge
 * text is white.
 * A11Y-03: running-text links are underlined; nav/footer/card links are not.
 * UI-03: footer headings are 12px/600/uppercase/Spline/muted on one line.
 * reducedMotion avoids mid-transition computed sizes. GET-only.
 */

test.use({ reducedMotion: 'reduce' })

const SKIP = 'computed-style checks run once, in Chromium'
const BLOG_POST = '__first_blog_post__'
const PAGES = [
  '/',
  '/about',
  '/projects',
  '/projects/revenue-kpi',
  '/projects/deal-funnel',
  '/blog',
  BLOG_POST,
  '/contact',
  '/resume',
  '/tools',
  '/tools/pipeline-coverage-calculator',
  '/tools/revops-maturity-scorecard',
  '/privacy',
  '/contact/sent',
  '/this-page-does-not-exist',
]

/** Read-only page (non-GET aborted) at the given viewport. */
async function getOnlyAtSize(page: Page, width: number, height: number): Promise<void> {
  await getOnly(page)
  await page.setViewportSize({ width, height })
}

/** Read-only home page, loaded. */
async function openHomeGetOnly(page: Page): Promise<void> {
  await getOnly(page)
  await page.goto('/')
  await page.waitForLoadState('load')
}

/**
 * A computed colour as canvas channels ("r,g,b[,a]"), so equal colours compare equal
 * whatever syntax the engine reports (rgb(), oklch(), color()).
 */
async function colourChannels(page: Page, css: string, channels: 3 | 4): Promise<string> {
  return page.evaluate(
    ([value, count]) => {
      const ctx = document.createElement('canvas').getContext('2d')
      if (!ctx) throw new Error('2d canvas unavailable')
      ctx.fillStyle = '#000'
      ctx.fillStyle = value
      ctx.fillRect(0, 0, 1, 1)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, count)).join(',')
    },
    [css, channels] as const,
  )
}

/** A populated category page: the sitemap lists only categories with a published post. */
async function firstCategory(page: Page): Promise<string> {
  const sitemap = await (await page.request.get('/sitemap.xml')).text()
  const path = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)]
    .map((m) => new URL(m[1] ?? '').pathname)
    .find((p) => p.startsWith('/blog/category/'))
  expect(path, 'DB is up but the sitemap lists no blog category').toBeTruthy()
  return path as string
}

for (const path of PAGES) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test(`no text below 12px: ${path} @${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', SKIP)
      await getOnlyAtSize(page, width, height)
      let target = path
      if (path === BLOG_POST) {
        test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
        target = await firstPostHref(page)
      }
      await page.goto(target)
      await settlePage(page)

      const small = await page.evaluate(() => {
        const out: { tag: string; cls: string; text: string; size: number }[] = []
        const hasOwnText = (el: Element) =>
          Array.from(el.childNodes).some(
            (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
          )
        for (const el of Array.from(document.body.querySelectorAll('*'))) {
          const isSvgText = el.tagName.toLowerCase() === 'text' || el.tagName.toLowerCase() === 'tspan'
          if (!isSvgText && !hasOwnText(el)) continue
          if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue
          const visible = (el as HTMLElement).checkVisibility?.() ?? true
          if (!visible && !el.classList.contains('sr-only')) continue
          const size = Number.parseFloat(getComputedStyle(el).fontSize)
          if (size < 12) {
            out.push({
              tag: el.tagName.toLowerCase(),
              cls: String(el.getAttribute('class') ?? '').slice(0, 80),
              text: (el.textContent ?? '').trim().slice(0, 40),
              size,
            })
          }
        }
        return out
      })
      expect(small, JSON.stringify(small, null, 1)).toEqual([])
    })
  }
}

test.describe('running-text links', () => {
  test('home mailto link is underlined; header/footer/card links are not', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', SKIP)
    await openHomeGetOnly(page)

    const mailto = page.locator('main p a[href^="mailto:"]')
    expect(await mailto.count()).toBeGreaterThan(0)
    for (const link of await mailto.all()) {
      expect(await link.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain(
        'underline',
      )
    }
  })

  test('home nav, footer and card links are not underlined', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', SKIP)
    await openHomeGetOnly(page)

    const offenders = await page.evaluate(() => {
      const bad: string[] = []
      const links = [
        ...Array.from(document.querySelectorAll('header a')),
        ...Array.from(document.querySelectorAll('footer a')),
        ...Array.from(document.querySelectorAll('main a')).filter((a) => a.querySelector('h1,h2,h3,h4')),
      ]
      for (const a of links) {
        const line = getComputedStyle(a).textDecorationLine
        if (line !== 'none') bad.push(`${a.getAttribute('href')}: ${line}`)
      }
      return bad
    })
    expect(offenders).toEqual([])
  })

  test('privacy running-text links are underlined', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', SKIP)
    await getOnly(page)
    await page.goto('/privacy')
    await page.waitForLoadState('load')

    const links = page.locator('main p a, main li a')
    expect(await links.count()).toBeGreaterThan(0)
    for (const link of await links.all()) {
      expect(await link.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain(
        'underline',
      )
    }
  })

  test('contact privacy link is underlined', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', SKIP)
    await getOnly(page)
    await page.goto('/contact')
    await page.waitForLoadState('load')

    const link = page.locator('main p a[href="/privacy"]').first()
    await expect(link).toBeVisible()
    expect(await link.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain(
      'underline',
    )
  })

  test('blog post body links are underlined and differ from body text colour', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', SKIP)
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await getOnly(page)
    await page.goto(await firstPostHref(page))
    await page.waitForLoadState('load')

    const links = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.blog-content a')).map((a) => {
        const parent = a.parentElement ?? a
        return {
          href: a.getAttribute('href'),
          line: getComputedStyle(a).textDecorationLine,
          linkCss: getComputedStyle(a).color,
          parentCss: getComputedStyle(parent).color,
        }
      }),
    )
    for (const r of links) {
      expect(r.line, `${r.href} underline`).toContain('underline')
      const linkColour = await colourChannels(page, r.linkCss, 4)
      const parentColour = await colourChannels(page, r.parentCss, 4)
      expect(linkColour, `${r.href} colour differs from paragraph`).not.toBe(parentColour)
    }
  })
})

test('Featured badge text is white', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', SKIP)
  await getOnly(page)
  await page.goto('/projects')
  await page.waitForLoadState('load')

  const badge = page.getByText('Featured', { exact: true }).first()
  await expect(badge).toBeVisible()
  const colour = await colourChannels(page, await badge.evaluate((el) => getComputedStyle(el).color), 3)
  expect(colour).toBe('255,255,255')
})

for (const width of [320, 390, 768, 1440]) {
  test(`footer headings @${width}px`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', SKIP)
    await getOnly(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await page.waitForLoadState('load')
    await page.evaluate(() => document.fonts.ready)

    const measured = await page.evaluate(() => {
      const linkEl = document.querySelector('footer nav ul a')
      const linkCss = linkEl ? getComputedStyle(linkEl).color : ''
      const rows = Array.from(document.querySelectorAll('footer nav h2')).map((h) => {
        const cs = getComputedStyle(h)
        return {
          text: (h.textContent ?? '').trim(),
          size: cs.fontSize,
          weight: cs.fontWeight,
          transform: cs.textTransform,
          family: cs.fontFamily,
          lineHeight: cs.lineHeight,
          colourCss: cs.color,
          height: h.getBoundingClientRect().height,
          overflow: h.scrollWidth - h.clientWidth,
          top: Math.round(h.getBoundingClientRect().top),
          listTop: Math.round(h.parentElement?.querySelector('ul')?.getBoundingClientRect().top ?? -1),
        }
      })
      return { linkCss, rows }
    })
    const linkColour = measured.linkCss ? await colourChannels(page, measured.linkCss, 3) : ''
    const result = await Promise.all(
      measured.rows.map(async ({ colourCss, ...rest }) => ({
        ...rest,
        colour: await colourChannels(page, colourCss, 3),
        linkColour,
      })),
    )

    expect(result).toHaveLength(3)
    for (const h of result) {
      expect(h.size, h.text).toBe('12px')
      expect(h.weight, h.text).toBe('600')
      expect(h.transform, h.text).toBe('uppercase')
      expect(h.family, h.text).toMatch(/spline/i)
      expect(h.colour, h.text).toBe(h.linkColour)
      expect(h.lineHeight, h.text).toBe('16px')
      expect(h.overflow, `${h.text} stays inside its column`).toBeLessThanOrEqual(0)
      // One line wherever it fits. At 320 the 'Revenue Operations' column (about 132px) is
      // narrower than the uppercase label (about 138px), so that heading alone may wrap (25.1).
      if (!(width === 320 && h.text === 'Revenue Operations')) {
        expect(h.height, `${h.text} single line`).toBeLessThanOrEqual(Number.parseFloat(h.lineHeight) + 1)
      }
    }
    // Sections side by side start their lists on one line even when a heading wraps (subgrid).
    const byRow = new Map<number, number[]>()
    for (const h of result) byRow.set(h.top, [...(byRow.get(h.top) ?? []), h.listTop])
    for (const [top, listTops] of byRow) {
      expect(new Set(listTops).size, `lists beside each other at heading y=${top}`).toBe(1)
    }
  })
}

// UI-09: every chart title on the project pages shares one header style.
// Pages converted in 12-06/12-07 pass only after those plans land.
test.describe('chart titles share one header style (UI-09)', () => {
  const routes = [
    '/projects/revenue-kpi',
    '/projects/deal-funnel',
    '/projects/lead-attribution',
    '/projects/customer-lifetime-value',
    '/projects/multi-channel-attribution',
    '/projects/revenue-operations-center',
  ]

  for (const route of routes) {
    test(`${route} chart titles`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', SKIP)
      await getOnly(page)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(route)
      await settlePage(page)
      // Charts are lazy chunks behind skeletons; read titles only once one has mounted.
      await expect(page.locator('[data-slot="chart-title"]').first()).toBeVisible()

      const titles = await page.locator('[data-slot="chart-title"]').evaluateAll((els) =>
        els
          .filter((el) => (el as HTMLElement).getClientRects().length > 0)
          .map((el) => {
            const cs = getComputedStyle(el)
            return {
              text: el.textContent ?? '',
              size: cs.fontSize,
              weight: cs.fontWeight,
              family: cs.fontFamily,
              align: cs.textAlign,
            }
          })
      )

      expect(titles.length, `${route} has chart titles`).toBeGreaterThan(0)
      for (const t of titles) {
        expect(t.size, t.text).toBe('15.75px')
        expect(t.weight, t.text).toBe('600')
        expect(t.family, t.text).toMatch(/spline/i)
        expect(['start', 'left'], t.text).toContain(t.align)
      }
    })
  }
})

// Mirrors --h1-font-size in src/app/globals.css (pinned by globals-cascade.test.ts):
// 30px at 320 rising 3.75vw (18px + 3.75vw) to 42px at 640, 42px from 640 up; unitless 1.25 line-height.
function expectedH1(width: number): { size: number; lineHeight: number } {
  const size = width >= 640 ? 42 : Math.max(30, 18 + width * 0.0375)
  return { size, lineHeight: size * 1.25 }
}

// SCALE-01 / D-04: every page H1 comes from the one base rule; fluid below 640
// (30px at 320), 42px from 640 up (25.1).
test.describe('one H1 definition (SCALE-01)', () => {
  const BLOG_CATEGORY = '__first_blog_category__'
  const MISSING = '/this-page-does-not-exist'
  const h1Pages = [...PAGES, '/resume/view', BLOG_CATEGORY]

  for (const path of h1Pages) {
    for (const [width, height] of [
      [1440, 900],
      [640, 900],
      [390, 844],
      [320, 700],
    ] as const) {
      test(`${path} h1 @${width}px`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', SKIP)
        await getOnlyAtSize(page, width, height)
        let target = path
        if (path === BLOG_POST || path === BLOG_CATEGORY) {
          test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
          target = path === BLOG_POST ? await firstPostHref(page) : await firstCategory(page)
        }
        // A themed not-found also renders one base-rule h1, so a page that starts
        // answering 404 would pass every style check below without being measured.
        const response = await page.goto(target)
        expect(response?.status(), `${target} status`).toBe(path === MISSING ? 404 : 200)
        await settlePage(page)
        await page.evaluate(() => document.fonts.ready)

        const h1 = page.locator('main h1')
        await expect(h1).toHaveCount(1)
        const style = await h1.evaluate((el) => {
          const cs = getComputedStyle(el)
          return {
            size: cs.fontSize,
            weight: cs.fontWeight,
            family: cs.fontFamily,
            lineHeight: cs.lineHeight,
            wrap: cs.getPropertyValue('text-wrap') || cs.getPropertyValue('text-wrap-style'),
            wrapStyle: cs.getPropertyValue('text-wrap-style'),
          }
        })
        const expected = expectedH1(width)
        if (width >= 640) {
          expect(style.size, `${path} font-size`).toBe('42px')
          expect(style.lineHeight, `${path} line-height`).toBe('52.5px')
        } else {
          expect(parseFloat(style.size), `${path} font-size`).toBeCloseTo(expected.size, 2)
          expect(parseFloat(style.lineHeight), `${path} line-height`).toBeCloseTo(
            expected.lineHeight,
            1
          )
        }
        expect(style.weight, `${path} font-weight`).toBe('600')
        expect(style.family, `${path} font-family`).toMatch(/Playfair/i)
        expect([style.wrap, style.wrapStyle].join(' '), `${path} text-wrap`).toContain('balance')
      })
    }
  }
})
