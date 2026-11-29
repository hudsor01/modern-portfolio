'use client'

import { Suspense, use, type ReactNode } from 'react'
import { browser } from 'react-dom'

/**
 * Every project page is prerendered (`export const dynamic = 'force-static'`), so its
 * HTML cannot know the request's `?tab=`. Under `force-static`, `useSearchParams()` —
 * which nuqs's Next App Router adapter (`nuqs/adapters/next/app`) reads the query
 * through — does not bail out to client rendering during the prerender
 * (`useDynamicSearchParams` returns early when `workStore.forceStatic`); it reads
 * empty params, so the HTML always holds the default tab. On a `?tab=channels`
 * load the browser's first render picks the URL's tab, the markup does not match,
 * and React throws "Hydration failed" (minified #418) as an uncaught page error.
 *
 * The fix is what the docs prescribe for a Client Component whose first browser
 * render cannot match the server HTML: render it only in the browser, inside a
 * Suspense boundary whose fallback becomes the prerendered HTML.
 *   - next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md,
 *     "Prerendering": the tree that reads search params is client-side rendered up
 *     to the closest Suspense boundary.
 *   - next/dist/docs/01-app/02-guides/single-page-applications.md, "Rendering
 *     components only in the browser": "Use `use(browser())` only when a Client
 *     Component's first browser render cannot match server-rendered HTML. During
 *     prerendering, `use(browser())` suspends to the closest `<Suspense>` boundary.
 *     The fallback becomes the component's initial HTML."
 * React reports a `browser()` bailout through `onBrowserBailout` with an empty
 * digest, so the browser client-renders the boundary without a recoverable error.
 *
 * Everything that renders differently per tab (the tab content and the tab buttons'
 * pressed state) goes inside one of these; everything else stays prerendered, so the
 * fallback must reserve the space its children will fill.
 */
const REASON =
  "A project page's active tab comes from the URL's ?tab=, which its static prerender cannot see."

function BrowserOnly({ children }: { children: ReactNode }) {
  use(browser(REASON))
  return children
}

export function TabStateBoundary({
  fallback,
  children,
}: {
  fallback: ReactNode
  children: ReactNode
}) {
  return (
    <Suspense fallback={fallback}>
      <BrowserOnly>{children}</BrowserOnly>
    </Suspense>
  )
}
