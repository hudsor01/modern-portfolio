import { expect, test } from '@playwright/test'

/**
 * Above-the-fold content paints visible, so every page has a real LCP.
 *
 * Chrome never takes an element first painted at opacity 0 as an LCP candidate.
 * Home used to wrap the whole page (header included) in `animate-fade-in-up`, so
 * it usually recorded no LCP (Lighthouse NO_LCP, performance score 0); the
 * project title sections and the résumé hero faded the same way, and the résumé
 * body shipped `opacity-0` from the server until an IntersectionObserver fired.
 *
 * The LCP API alone is a race (a first paint that lands before the animation
 * starts records one), so the gate is deterministic: with JavaScript off (the
 * server render, no hydration gate) and every animation frozen at time 0 (what
 * the first paint shows), the header and every h1/h2 in the first viewport must
 * be fully opaque. The LCP check then confirms the outcome in Chromium.
 * None of these routes reads the database.
 */

const ROUTES = [
  '/',
  '/about',
  '/projects',
  '/projects/revenue-kpi',
  '/projects/deal-funnel',
  '/projects/lead-attribution',
  '/projects/churn-retention',
  '/contact',
  '/resume',
  '/tools',
  '/tools/pipeline-coverage-calculator',
  '/tools/revops-maturity-scorecard',
]

test.describe('first paint, server render', () => {
  test.use({ javaScriptEnabled: false })

  for (const route of ROUTES) {
    test(`${route}: header and first-viewport headings are opaque at time 0`, async ({ page }) => {
      await page.goto(route, { waitUntil: 'load' })
      const hidden = await page.evaluate(() => {
        for (const animation of document.getAnimations()) {
          animation.pause()
          animation.currentTime = 0
        }
        const effectiveOpacity = (el: Element) => {
          let opacity = 1
          for (let e: Element | null = el; e; e = e.parentElement)
            opacity *= Number(getComputedStyle(e).opacity)
          return opacity
        }
        const targets = [...document.querySelectorAll('header, h1, h2')].filter((e) => {
          const box = e.getBoundingClientRect()
          return box.height > 0 && box.top < innerHeight
        })
        return {
          checked: targets.length,
          hidden: targets
            .filter((e) => effectiveOpacity(e) < 0.99)
            .map((e) => `${e.tagName} "${(e.textContent ?? '').trim().slice(0, 30)}"`),
        }
      })
      expect(hidden.checked, `${route}: nothing to check`).toBeGreaterThan(1)
      expect(hidden.hidden, `${route}: painted at opacity 0`).toEqual([])
    })
  }
})

test.describe('largest contentful paint', () => {
  for (const route of ROUTES) {
    test(`${route} records an LCP inside <main>`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'largest-contentful-paint entries are Chromium-only')
      await page.goto(route, { waitUntil: 'load' })
      const lcp = await page.evaluate(
        () =>
          new Promise<{ count: number; inMain: boolean; element: string }>((resolve) => {
            const entries: LargestContentfulPaint[] = []
            const observer = new PerformanceObserver((list) => {
              entries.push(...(list.getEntries() as LargestContentfulPaint[]))
            })
            observer.observe({ type: 'largest-contentful-paint', buffered: true })
            setTimeout(() => {
              observer.disconnect()
              const element = entries.at(-1)?.element ?? null
              resolve({
                count: entries.length,
                inMain: element?.closest('main') != null,
                element: element ? `${element.tagName}.${element.className}` : 'none',
              })
            }, 500)
          })
      )
      expect(lcp.count, `${route}: no LCP entry`).toBeGreaterThan(0)
      expect(lcp.inMain, `${route}: LCP is ${lcp.element}, outside <main>`).toBe(true)
    })
  }
})
