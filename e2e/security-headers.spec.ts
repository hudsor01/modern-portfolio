import {
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
  type Page,
  test,
  expect,
} from '@playwright/test'
import { guardRequests } from './_helpers/hydration'
import { fetchResumePdf } from './_helpers/resume-pdf'
import { EXTRA_ROUTES, sweptSitemapPaths } from './_helpers/sitemap'

/**
 * Security Headers E2E Tests
 *
 * Validates that all security headers are correctly applied on page and API
 * responses, and that CSRF enforcement is working as expected.
 *
 * This test suite provides automated regression testing for the security
 * hardening done in Plans 01-01 and 01-02. It prevents silent removal of
 * security headers in future deploys.
 */

/**
 * Give a request its own rate-limit bucket.
 *
 * The limiter keys on `${bucket}:${clientIp}` — the preset's namespace plus the
 * bare client IP, with NO User-Agent component (src/lib/api-request.ts,
 * src/lib/rate-limiter/store.ts). `x-forwarded-for` is the LAST header
 * consulted, after the platform-set `x-vercel-forwarded-for`, `x-real-ip` and
 * `cf-connecting-ip`; against a local standalone server none of those are
 * present, so the header we send here is what forms the key — which is what
 * lets each test claim a fresh bucket.
 *
 * Without this, the admin-gated blog POSTs below are order- and history-
 * dependent: they hit `RateLimitPresets.sensitive` (10/hr, 30-minute block), so
 * running the 4-browser suite a third time against one long-lived server turns
 * the expected 401 into a 429. Restarting the server "fixed" it, which is
 * exactly the kind of hidden coupling that makes a CI failure unreproducible.
 *
 * This is safe to rely on only because it is a *test-local* affordance: in
 * production Vercel overwrites `x-forwarded-for` with the real client IP and
 * does not forward external values, precisely to stop this being spoofable.
 * See https://vercel.com/docs/headers/request-headers
 */
function ownRateLimitBucket(): Record<string, string> {
  // Random, not a counter: Playwright gives each spec file its own worker
  // process, so a module-level counter restarts at 1 in every worker and the
  // four browser projects would all land on the same handful of addresses.
  // 203.0.113.0/24 is TEST-NET-3 (RFC 5737), reserved for documentation and
  // guaranteed never to be a real client address.
  const octet = Math.floor(Math.random() * 256)
  return { 'X-Forwarded-For': `203.0.113.${octet}` }
}

/** An unauthenticated JSON POST to an admin-gated route answers 401: the token check precedes CSRF. */
async function expectAdminGate(request: APIRequestContext, path: string, name: string): Promise<void> {
  const response = await request.post(path, {
    data: { name },
    headers: { 'Content-Type': 'application/json', ...ownRateLimitBucket() },
  })
  expect(response.status()).toBe(401)
}

/** A JSON POST to /api/contact with no CSRF token (neither cookie nor header). */
function postContactWithoutCsrf(request: APIRequestContext): Promise<APIResponse> {
  return request.post('/api/contact', {
    data: { name: 'Test', email: 'test@example.com', message: 'Hello' },
    headers: { 'Content-Type': 'application/json' },
  })
}

test.describe('Security Headers', () => {

  test.describe('Page Response Headers', () => {

    test('home page returns X-Frame-Options: DENY', async ({ request }) => {
      const response = await request.get('/')
      expect(response.headers()['x-frame-options']).toBe('DENY')
    })

    test('home page returns X-Content-Type-Options: nosniff', async ({ request }) => {
      const response = await request.get('/')
      expect(response.headers()['x-content-type-options']).toBe('nosniff')
    })

    test('home page returns Referrer-Policy: strict-origin-when-cross-origin', async ({ request }) => {
      const response = await request.get('/')
      expect(response.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin')
    })

    test('home page returns Content-Security-Policy', async ({ request, baseURL }) => {
      // Note: nonces and strict-dynamic were intentionally removed (commit 20f2fab):
      // Next.js 16 proxy doesn't propagate nonces to framework-generated inline
      // scripts (hydration bootstrap), so we use 'unsafe-inline' without a nonce.
      const response = await request.get('/')
      const csp = response.headers()['content-security-policy']
      expect(csp).toBeDefined()
      expect(csp).toContain("default-src 'self'")
      expect(csp).toContain("frame-ancestors 'none'")

      // proxy.ts emits `upgrade-insecure-requests` only when the request was
      // served over HTTPS. For HTTP origins (local dev / standalone smoke
      // test), it's omitted to keep WebKit from upgrading subresource URLs
      // and 404'ing. Mirror that: assert presence iff baseURL is HTTPS.
      const isHttps = baseURL?.startsWith('https://') ?? false
      if (isHttps) {
        expect(csp).toContain('upgrade-insecure-requests')
      } else {
        expect(csp).not.toContain('upgrade-insecure-requests')
      }
    })

    test('CSP locks frame-src and object-src to self', async ({ request }) => {
      const response = await request.get('/')
      const csp = response.headers()['content-security-policy'] || ''
      const frameSrc = csp.split(';').find((d) => d.trim().startsWith('frame-src')) || ''
      const objectSrc = csp.split(';').find((d) => d.trim().startsWith('object-src')) || ''
      expect(frameSrc).toContain("'self'")
      expect(objectSrc).toContain("'self'")
      // Neither should permit arbitrary HTTPS hosts
      expect(frameSrc).not.toContain('https:')
      expect(objectSrc).not.toContain('https:')
    })

    test('CSP script-src does not contain unsafe-eval in production', async ({ request }) => {
      // 'unsafe-inline' is deliberately retained on script-src (see comment above);
      // 'unsafe-eval' is only added in development for HMR.
      const response = await request.get('/')
      const csp = response.headers()['content-security-policy'] || ''
      const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src')) || ''
      expect(scriptSrc).not.toContain("'unsafe-eval'")
    })

    test.describe('Permissions-Policy (HDR-06)', () => {
      const EXACT = 'camera=(), microphone=(), geolocation=()'
      // Header parse problems say "Permissions-Policy"; feature violations say
      // "Permissions policy violation" (Chromium, both from the console).
      const PERMISSIONS_POLICY_MESSAGE = /permissions[- ]policy/i
      /** Wait after the last page's `load`, so a message logged late still lands. */
      const SETTLE_MS = 1000

      interface Visit {
        path: string
        page: Page
        /** Permissions-Policy on the main-document response. */
        header: string | undefined
        /** Matching console messages from this page only. */
        messages: string[]
      }

      /**
       * Load `path` in its own page with its own console listener, so every
       * message is attributed to the page that logged it. The page stays open
       * (and keeps collecting) until settleAndClose.
       */
      async function visit(
        context: BrowserContext,
        path: string,
        prepare?: (page: Page) => Promise<void>,
      ): Promise<Visit> {
        const page = await context.newPage()
        const messages: string[] = []
        page.on('console', (m) => {
          if (PERMISSIONS_POLICY_MESSAGE.test(m.text())) messages.push(m.text())
        })
        await guardRequests(page)
        await prepare?.(page)
        const response = await page.goto(path, { waitUntil: 'load' })
        return { path, page, header: response?.headers()['permissions-policy'], messages }
      }

      /** Settle after the last load, then close every page; returns `path: message` lines. */
      async function settleAndClose(visits: Visit[]): Promise<string[]> {
        await visits.at(-1)?.page.waitForTimeout(SETTLE_MS)
        const lines = visits.flatMap((v) => v.messages.map((text) => `${v.path}: ${text}`))
        for (const v of visits) await v.page.close()
        return lines
      }

      test('is exactly camera, microphone, geolocation on pages and the API', async ({
        request,
      }) => {
        for (const path of ['/', '/blog', '/api/health']) {
          const response = await request.get(path)
          expect(response.headers()['permissions-policy'], path).toBe(EXACT)
        }
      })

      test('every swept page has the exact header and logs no Permissions-Policy warning in Chromium', async ({
        context,
        request,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== 'chromium',
          'only Chromium reports Permissions-Policy parse problems to the console',
        )
        test.setTimeout(240_000)
        const paths = [...(await sweptSitemapPaths(request)), ...EXTRA_ROUTES]
        const visits: Visit[] = []
        for (const path of paths) visits.push(await visit(context, path))
        const messages = await settleAndClose(visits)
        expect(
          visits.filter((v) => v.header !== EXACT).map((v) => `${v.path}: ${v.header}`),
          'main-document Permissions-Policy',
        ).toEqual([])
        expect(messages).toEqual([])
      })

      test('negative control: a changed header, an unrecognised feature and a violation are caught', async ({
        context,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== 'chromium',
          'only Chromium reports Permissions-Policy parse problems to the console',
        )
        const altered = 'camera=(), definitely-not-a-feature=()'
        const visits = [
          await visit(context, '/about', async (page) => {
            await page.route('**/about', async (route) => {
              const res = await route.fetch()
              await route.fulfill({
                response: res,
                headers: { ...res.headers(), 'permissions-policy': altered },
              })
            })
          }),
          // A clean page loaded after it: the warning stays attributed to /about.
          await visit(context, '/'),
          // Using a feature the real header denies: Chromium logs a
          // "Permissions policy violation" (space, no hyphen).
          await visit(context, '/tools', async (page) => {
            await page.addInitScript(() =>
              addEventListener('load', () =>
                navigator.geolocation.getCurrentPosition(
                  () => {},
                  () => {},
                ),
              ),
            )
          }),
        ]
        const messages = await settleAndClose(visits)
        expect(visits.map((v) => [v.path, v.header])).toEqual([
          ['/about', altered],
          ['/', EXACT],
          ['/tools', EXACT],
        ])
        expect(messages.filter((m) => m.startsWith('/: '))).toEqual([])
        expect(
          messages.some((m) => m.startsWith('/about: ') && /definitely-not-a-feature/.test(m)),
        ).toBe(true)
        expect(
          messages.some(
            (m) => m.startsWith('/tools: ') && /permissions policy violation/i.test(m),
          ),
        ).toBe(true)
      })
    })

    test('blog page returns same core security headers', async ({ request }) => {
      const response = await request.get('/blog')
      expect(response.headers()['x-frame-options']).toBe('DENY')
      expect(response.headers()['x-content-type-options']).toBe('nosniff')
      const csp = response.headers()['content-security-policy']
      expect(csp).toBeDefined()
      expect(csp).toContain("default-src 'self'")
      expect(csp).toContain("frame-ancestors 'none'")
    })

    test('projects page returns X-Frame-Options: DENY', async ({ request }) => {
      const response = await request.get('/projects')
      expect(response.headers()['x-frame-options']).toBe('DENY')
      expect(response.headers()['x-content-type-options']).toBe('nosniff')
    })

    test('contact page returns security headers and CSP', async ({ request }) => {
      const response = await request.get('/contact')
      expect(response.headers()['x-frame-options']).toBe('DENY')
      const csp = response.headers()['content-security-policy']
      expect(csp).toBeDefined()
      expect(csp).toContain("default-src 'self'")
    })

    // PDF assets are an intentional carve-out: the resume viewer embeds
    // RESUME_PDF_PATH in <object>, which requires both
    // X-Frame-Options: SAMEORIGIN (set by the route-specific rule in
    // next.config.js) AND no CSP `frame-ancestors 'none'` (achieved by
    // excluding .pdf from src/proxy.ts matcher). Both rules silently
    // coupled to cause the original bug — this test pins both directions.
    test('PDF assets return SAMEORIGIN, no CSP, and preserved global headers', async ({ request }) => {
      // Carve-out: SAMEORIGIN (not the global DENY) and CSP fully absent; kept out of
      // search results (noindex), since /resume is the page searchers should land on.
      const response = await fetchResumePdf(request, { frameOptions: 'SAMEORIGIN', robotsTag: 'noindex' })
      // Global headers from next.config.js /(.*) rule still merged in.
      expect(response.headers()['x-content-type-options']).toBe('nosniff')
      expect(response.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin')
    })

  })

  test.describe('CSRF Enforcement', () => {

    test('POST /api/contact without CSRF token returns 403', async ({ request }) => {
      const response = await postContactWithoutCsrf(request)
      expect(response.status()).toBe(403)
    })

    // /api/blog/tags and /api/blog/categories are gated by an admin Bearer token
    // (Authorization header) BEFORE the CSRF check runs. A cross-origin CSRF
    // attacker cannot set a custom Authorization header nor know ADMIN_API_TOKEN,
    // so an unauthenticated POST is genuinely unauthorized: the route correctly
    // returns 401 (auth) before it would return 403 (CSRF). This precedence is
    // pinned in the route unit tests. The standalone CSRF-403 contract is covered
    // by the /api/contact tests above, which have no admin gate.
    test('POST /api/blog/tags without admin token returns 401 (auth precedes CSRF)', async ({ request }) => {
      await expectAdminGate(request, '/api/blog/tags', 'Test Tag')
    })

    test('POST /api/blog/categories without admin token returns 401 (auth precedes CSRF)', async ({ request }) => {
      await expectAdminGate(request, '/api/blog/categories', 'Test Category')
    })

    test('CSRF rejection response contains expected error message', async ({ request }) => {
      const response = await postContactWithoutCsrf(request)
      expect(response.status()).toBe(403)
      const body = await response.json()
      expect(body.success).toBe(false)
      expect(body.error).toBeDefined()
    })

    // Regression pin for the RangeError-on-length-mismatch bug fixed in
    // PR #101: a malformed (wrong-length) CSRF token must return 403, not 500.
    // Pre-fix, crypto.timingSafeEqual threw on the unequal Buffers and the
    // throw escaped the route handler. /api/contact is CSRF-protected and
    // (unlike /api/blog/*) doesn't require admin bearer auth, so the CSRF
    // check is reachable end-to-end without additional setup.
    test('POST with malformed-length CSRF token returns 403, not 500', async ({ request }) => {
      const response = await request.post('/api/contact', {
        data: { name: 'Test', email: 'test@example.com', message: 'Hello' },
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': 'short',
          Cookie: `__csrf_token=${'a'.repeat(64)}`,
        },
      })
      expect(response.status()).toBe(403)
    })

  })

  test.describe('Page cache headers', () => {
    // CDN-Cache-Control is Vercel's edge TTL; Cache-Control reaches the browser
    // as is once CDN-Cache-Control is set. A stale-while-revalidate there let
    // Chrome serve day-old RSC payloads from its own cache and revalidate them
    // in a background request networkidle waited ~30 s on. Requested as both
    // the document and the RSC prefetch the nav links issue.
    // revenue-kpi, lead-attribution and churn-retention are the ISR routes. A local
    // standalone server always lets the
    // next.config.js rule win, so these cases only show the rule covers that
    // route; they pass with or without `expireTime` and cannot see the Vercel
    // cache-HIT header (AUD-03). That is guarded by `bun run check:isr-expire`
    // (CI build job: expire equals revalidate in the prerender manifest) and the
    // post-merge production curl.
    for (const path of [
      '/blog',
      '/projects',
      '/projects/revenue-kpi',
      '/projects/lead-attribution',
      '/projects/churn-retention',
      '/tools',
      '/blog?q=revenue',
    ]) {
      for (const rsc of [false, true]) {
        test(`${path}${rsc ? ' (RSC prefetch)' : ''} is fresh-only in the browser`, async ({
          request,
        }) => {
          const response = await request.get(
            rsc ? `${path}${path.includes('?') ? '&' : '?'}_rsc=e2e` : path,
            rsc ? { headers: { rsc: '1', 'next-router-prefetch': '1' } } : undefined
          )
          expect(response.status()).toBe(200)
          const browser = response.headers()['cache-control'] ?? ''
          expect(browser).toContain('max-age=0')
          expect(browser).not.toContain('stale-while-revalidate')
          expect(response.headers()['cdn-cache-control']).toBe(
            path.includes('?q=') ? 'max-age=60' : 'max-age=3600'
          )
        })
      }
    }
  })

  test.describe('API Route Headers', () => {

    test('GET /api/blog/tags returns defined Cache-Control header', async ({ request }) => {
      const response = await request.get('/api/blog/tags')
      const cacheControl = response.headers()['cache-control']
      expect(cacheControl).toBeDefined()
    })

    test('GET /api/blog/categories returns defined Cache-Control header', async ({ request }) => {
      const response = await request.get('/api/blog/categories')
      const cacheControl = response.headers()['cache-control']
      expect(cacheControl).toBeDefined()
    })

    test('API routes return X-Content-Type-Options: nosniff from next.config.js', async ({ request }) => {
      // The global next.config.js header rule applies to all routes including API
      const response = await request.get('/api/blog/tags')
      // API routes get X-Frame-Options and other headers from next.config.js /(.*) rule
      expect(response.headers()['x-content-type-options']).toBe('nosniff')
    })

  })

})
