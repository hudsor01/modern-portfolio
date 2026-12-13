import { type APIRequestContext, expect } from '@playwright/test'

/** Every pathname listed in /sitemap.xml, in document order. */
export async function sitemapPaths(request: APIRequestContext): Promise<string[]> {
  const xml = await (await request.get('/sitemap.xml')).text()
  return [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1] ?? '').pathname)
}

/** A path no route serves: the global not-found page. */
export const MISSING_ROUTE = '/this-page-does-not-exist'

/** Pages a whole-site sweep visits beyond the sitemap (noindex or not-found pages). */
export const EXTRA_ROUTES = ['/resume/view', '/contact/sent', MISSING_ROUTE] as const

interface SitemapListing {
  /** Pathnames from the `<loc>` parse every sweep uses. */
  paths: string[]
  /** Pathnames read a second, independent way (string splitting, no regex), for coverage tests. */
  rawPaths: string[]
}

/**
 * One sitemap fetch per worker, shared by every sweep test in it, so a coverage test and
 * the group tests in a worker read the same list. A rejected fetch fails every test in the
 * worker the same way.
 */
let listingCache: Promise<SitemapListing> | undefined

export function sitemapListing(request: APIRequestContext): Promise<SitemapListing> {
  listingCache ??= (async () => {
    const response = await request.get('/sitemap.xml')
    if (!response.ok()) throw new Error(`/sitemap.xml responded ${response.status()}`)
    const xml = await response.text()
    const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(
      (m) => new URL(m[1] as string).pathname,
    )
    const rawPaths = xml
      .split('<loc>')
      .slice(1)
      .map((chunk) => new URL(chunk.slice(0, chunk.indexOf('</loc>')).trim()).pathname)
    return { paths, rawPaths }
  })()
  return listingCache
}

/** The sitemap's paths; fails the test if it lists fewer than 20 (a broken sitemap would empty a sweep). */
export async function sweptSitemapPaths(request: APIRequestContext): Promise<string[]> {
  const { paths } = await sitemapListing(request)
  expect(paths.length, 'sitemap lists at least 20 URLs').toBeGreaterThanOrEqual(20)
  return paths
}

/**
 * The `index`-th of `groups` round-robin slices of `paths`. Callers sort `paths` first:
 * the sitemap orders posts by publishedAt only, so two workers can read posts that share
 * a timestamp in different orders, and sorting makes every worker compute the same groups.
 */
export function routeGroup(paths: string[], index: number, groups: number): string[] {
  return paths.filter((_, i) => i % groups === index)
}

/**
 * Every round-robin group of `paths`, failing the test unless there are at most
 * `groups * maxPerGroup` paths and every group holds between 1 and `maxPerGroup`.
 */
export function checkedRouteGroups(paths: string[], groups: number, maxPerGroup: number): string[][] {
  expect(paths.length, 'raise the group count: too many URLs for the groups').toBeLessThanOrEqual(
    groups * maxPerGroup,
  )
  const all = Array.from({ length: groups }, (_, i) => routeGroup(paths, i, groups))
  for (const [i, g] of all.entries()) {
    expect(g.length, `group ${i + 1} is non-empty`).toBeGreaterThan(0)
    expect(g.length, `group ${i + 1} stays within ${maxPerGroup}`).toBeLessThanOrEqual(maxPerGroup)
  }
  return all
}

const POST_PATH = /^\/blog\/(?!category\/)[^/]+$/

/** Every distinct post pathname the sitemap lists (category pages excluded). */
export async function sitemapPostPaths(request: APIRequestContext): Promise<string[]> {
  return [...new Set((await sitemapPaths(request)).filter((p) => POST_PATH.test(p)))]
}
