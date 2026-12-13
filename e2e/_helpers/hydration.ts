import type { Browser, ConsoleMessage, Page } from '@playwright/test'
import { getOnly } from './settle'

/**
 * Shared hydration watch for the deep-link specs (tab-hydration, projects-filter-hydration).
 * Not a spec: Playwright only collects `*.spec.ts`.
 */

export const SENTRY_INGEST = /^https:\/\/[^/]+\.ingest\.(?:[a-z]+\.)?sentry\.io\//

/**
 * The only console errors a local production server logs on these pages: Vercel Web
 * Analytics and Speed Insights load /_vercel/* scripts that only Vercel serves, so the
 * standalone server answers 404 (text/plain) and the browser refuses to run them.
 */
const VERCEL_SCRIPTS = ['/_vercel/insights/script.js', '/_vercel/speed-insights/script.js']

function isLocalVercelScriptError(message: ConsoleMessage, origin: string): boolean {
  const text = message.text()
  return VERCEL_SCRIPTS.some((path) => {
    const src = `${origin}${path}`
    return (
      (text === 'Failed to load resource: the server responded with a status of 404 (Not Found)' &&
        message.location().url === src) ||
      text ===
        `Refused to execute script from '${src}' because its MIME type ('text/plain') is not executable, and strict MIME type checking is enabled.` ||
      // WebKit's wording for the same refusal (nosniff on the 404 text/plain body).
      text ===
        `Refused to execute ${src} as script because "X-Content-Type-Options: nosniff" was given and its Content-Type is not a script MIME type.`
    )
  })
}

declare global {
  interface Window {
    __hydrationCls: number
  }
}

/** GET-only (aborts every non-GET) and Sentry envelopes fulfilled locally. */
export async function guardRequests(page: Page): Promise<void> {
  await getOnly(page)
  // Registered after getOnly, so it handles Sentry envelopes before getOnly aborts them.
  await page.route(SENTRY_INGEST, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
  )
}

/** Collect page/console errors and layout shift for a page, with requests guarded. */
export async function watchHydration(
  page: Page,
  baseURL: string | undefined,
): Promise<{ errors: string[]; cls: () => Promise<number> }> {
  const origin = new URL(baseURL as string).origin
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !isLocalVercelScriptError(m, origin)) {
      errors.push(`console.error: ${m.text()}`)
    }
  })
  await page.addInitScript(() => {
    window.__hydrationCls = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number }
        if (!shift.hadRecentInput) window.__hydrationCls += shift.value
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })
  await guardRequests(page)
  return { errors, cls: () => page.evaluate(() => window.__hydrationCls) }
}

/** Size the page, start watching, load `url` and wait for the network to go idle. */
export async function openWatched(
  page: Page,
  baseURL: string | undefined,
  width: number,
  url: string,
): Promise<{ errors: string[]; cls: () => Promise<number> }> {
  await page.setViewportSize({ width, height: 900 })
  const watch = await watchHydration(page, baseURL)
  await page.goto(url)
  await page.waitForLoadState('networkidle')
  return watch
}

/** A JavaScript-off page (GET-only) already at `url`; `close` disposes its context. */
export async function openWithoutJs(browser: Browser, url: string): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await guardRequests(page)
  await page.goto(url)
  return { page, close: () => context.close() }
}
