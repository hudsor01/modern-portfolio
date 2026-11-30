import { expect, test } from '@playwright/test'
import { getOnly } from './_helpers/settle'

/**
 * PERF-01 proof kept in the repo: Sentry Replay (rrweb) must stay out of first-load JS.
 *
 * Fetches each page's HTML, collects every `<script src>` the document loads up front,
 * fetches those chunks and requires that none carries the `__rrweb` marker. The replay
 * integration is added after the load event from a separate chunk, so it never appears in
 * this list. Two positive controls keep the negative check from passing vacuously after a
 * Sentry upgrade renames the marker. The DSN-independent one walks the chunk graph (Turbopack
 * encodes lazily loaded chunk paths as string literals in the chunks that load them) from the
 * initial scripts and requires a chunk not loaded up front to carry the marker, so it runs on
 * every build including CI's DSN-less one. The browser one loads the page and requires that a
 * chunk fetched after idle carries it, proving the chunk really loads; it runs only when the
 * build inlined a DSN (without one the SDK, and so replay, is disabled by design). Runs against
 * the production build only (a dev server bundles differently).
 */

/** The rrweb global marker. Every check here reads this one constant, so a seeded rename proves the positive controls bite. */
const REPLAY_MARKER = '__rrweb'

const ROUTES = ['/', '/contact']

/** A Sentry DSN as the build inlines it into client JS (`https://<key>@o<org>.ingest.<region>.sentry.io/<project>`). */
const INLINED_DSN = /https:\/\/[0-9a-f]+@o\d+\.ingest\.(?:[a-z]+\.)?sentry\.io\/\d+/

/** Every `/_next/static/` script the route's HTML loads up front. */
async function initialScripts(
  request: import('@playwright/test').APIRequestContext,
  route: string,
): Promise<string[]> {
  const html = await (await request.get(route)).text()
  return [
    ...new Set(
      [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map((m) =>
        (m[1] ?? '').replace(/&amp;/g, '&'),
      ),
    ),
  ].filter((src) => src.startsWith('/_next/static/'))
}

/** A chunk path as Turbopack's runtime writes it in the chunk that loads it (`"static/chunks/<name>.js"`). */
const CHUNK_REF = /["'](?:\/_next\/)?(static\/chunks\/[\w.~-]+\.js)["']/g
const MAX_CHUNKS = 400

/**
 * Breadth-first walk of the chunk graph from a route's initial scripts. `lazy` maps every reached
 * chunk that is not an initial script to the chunk that referenced it.
 */
async function lazyChunkGraph(
  request: import('@playwright/test').APIRequestContext,
  route: string,
): Promise<{ initial: Set<string>; lazy: Map<string, string> }> {
  const initial = new Set(await initialScripts(request, route))
  const seen = new Set(initial)
  const lazy = new Map<string, string>()
  const queue = [...initial]
  let fetched = 0
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    expect(fetched, `chunk graph from ${route} exceeded ${MAX_CHUNKS} chunks`).toBeLessThan(MAX_CHUNKS)
    fetched += 1
    const response = await request.get(next)
    expect(response.status(), next).toBe(200)
    for (const match of (await response.text()).matchAll(CHUNK_REF)) {
      const path = `/_next/${match[1]}`
      if (seen.has(path)) continue
      seen.add(path)
      lazy.set(path, next)
      queue.push(path)
    }
  }
  return { initial, lazy }
}

test.describe('replay stays out of first-load JS', () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'bundle contents are browser-independent; checked once')
  })

  for (const route of ROUTES) {
    test(`no initial <script src> chunk on ${route} contains ${REPLAY_MARKER}`, async ({ request }) => {
      const srcs = await initialScripts(request, route)
      // A page this size ships several framework + app chunks; zero means the parse broke.
      expect(srcs.length, `initial script chunks found on ${route}`).toBeGreaterThan(3)

      const offenders: string[] = []
      for (const src of srcs) {
        const response = await request.get(src)
        expect(response.status(), src).toBe(200)
        if ((await response.text()).includes(REPLAY_MARKER)) offenders.push(src)
      }
      expect(offenders, `first-load chunks containing ${REPLAY_MARKER} on ${route}`).toEqual([])
    })
  }

  test('positive control without a DSN: a lazily referenced chunk carries the replay marker', async ({
    request,
  }) => {
    test.setTimeout(120_000)
    const { initial, lazy } = await lazyChunkGraph(request, '/')
    expect(initial.size, 'initial script chunks on /').toBeGreaterThan(3)
    expect(lazy.size, 'chunks referenced but not loaded up front').toBeGreaterThan(0)

    const carriers: string[] = []
    for (const path of lazy.keys()) {
      const response = await request.get(path)
      expect(response.status(), path).toBe(200)
      if ((await response.text()).includes(REPLAY_MARKER)) carriers.push(path)
    }
    expect(
      carriers,
      `lazy chunks containing ${REPLAY_MARKER} (of ${lazy.size} lazy chunks scanned)`,
    ).not.toHaveLength(0)

    // Not loaded up front, checked against the document itself rather than the walk's own
    // seed set: no carrier is named anywhere in the HTML (script src, preload link or the
    // inline RSC payload, which lists the client chunks hydration loads), and no chunk the
    // HTML loads carries the marker.
    const html = await (await request.get('/')).text()
    const named = carriers.filter((path) => html.includes(path.replace(/^\/_next\//, '')))
    expect(named, `replay chunks named by the HTML of /`).toEqual([])
    const upFront: string[] = []
    for (const src of await initialScripts(request, '/')) {
      if ((await (await request.get(src)).text()).includes(REPLAY_MARKER)) upFront.push(src)
    }
    expect(upFront, `chunks the HTML of / loads that carry ${REPLAY_MARKER}`).toEqual([])
  })

  test('positive control: a chunk loaded after idle carries the replay marker', async ({
    page,
    request,
  }) => {
    // Replay only loads when the browser SDK is enabled, i.e. the build inlined
    // NEXT_PUBLIC_SENTRY_DSN. CI builds without Sentry secrets have none, so
    // there is nothing to load; with a DSN present the chunk must arrive.
    let hasDsn = false
    for (const src of await initialScripts(request, '/')) {
      if (INLINED_DSN.test(await (await request.get(src)).text())) {
        hasDsn = true
        break
      }
    }
    test.skip(!hasDsn, 'build has no NEXT_PUBLIC_SENTRY_DSN, so the browser SDK (and replay) is disabled')

    await getOnly(page)
    const chunks = new Set<string>()
    page.on('response', (response) => {
      const { pathname } = new URL(response.url())
      if (pathname.startsWith('/_next/static/') && pathname.endsWith('.js')) chunks.add(response.url())
    })
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    // Replay is added from its own chunk once the browser is idle, so poll until it has loaded.
    await expect
      .poll(
        async () => {
          for (const url of chunks) {
            const response = await request.get(url)
            if (response.ok() && (await response.text()).includes(REPLAY_MARKER)) return true
          }
          return false
        },
        { message: `no loaded /_next/static chunk contains ${REPLAY_MARKER}`, timeout: 30_000 },
      )
      .toBe(true)
  })
})
