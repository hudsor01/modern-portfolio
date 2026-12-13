import type { Page } from '@playwright/test'

/**
 * Serve `path`'s document with its server HTML rewritten by `transform`. Moved out of
 * sitemap-overflow's synthetic post test so every spec that changes server HTML shares
 * one interception. The server HTML is changed, not the live DOM: React does not patch
 * dangerouslySetInnerHTML content when it hydrates, and a node inserted into a
 * hydrating page before hydration finishes is a mismatch React discards.
 *
 * Register after `getOnly`/`guardRequests` so this sees the document first; everything
 * else falls back to them, which still abort every non-GET. A failed transform serves
 * the original document and is reported through `error()`, so it cannot hang the
 * navigation. `source` fetches another path's document (a DB-less shell for a path no
 * route serves); `status` overrides the response status.
 */
export async function routeDocument(
  page: Page,
  path: string,
  transform: (html: string) => string,
  options: { source?: string; status?: number } = {},
): Promise<{ bodies: string[]; error: () => string | undefined }> {
  const bodies: string[] = []
  let failure: string | undefined
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const req = route.request()
      if (req.method() !== 'GET' || req.resourceType() !== 'document') {
        await route.fallback()
        return
      }
      const response = await route.fetch(
        options.source ? { url: new URL(options.source, req.url()).href } : undefined,
      )
      const original = await response.text()
      let body = original
      try {
        body = transform(original)
      } catch (error) {
        failure = String(error)
      }
      bodies.push(body)
      const headers = { ...response.headers() }
      delete headers['content-encoding']
      delete headers['content-length']
      await route.fulfill({ status: options.status ?? response.status(), headers, body })
    },
  )
  return { bodies, error: () => failure }
}
