import type { APIRequestContext } from '@playwright/test'

/**
 * Whether the server under test has a working database.
 *
 * Most of this suite needs no database: the DB-backed routes degrade to empty
 * states, so most tests pass against an app built and served with no
 * `DATABASE_URL`. The tests that skip with `NEEDS_DATABASE` genuinely need one:
 * they read real post cards or posts, assert 404 behaviour for a slug that has
 * to be absent from a populated table, or land on /api/health or a post after a
 * redirect. They live in a11y-axe, a11y-typography, audit-regressions,
 * blog, case-redirects, control-scale, layout-stability, review-b-geometry,
 * rss-feed, skip-link and timezone-hydration (`grep -l NEEDS_DATABASE e2e`);
 * the list is not counted here because loops over widths and pages change the
 * per-file totals whenever a spec grows.
 *
 * Locally that is invisible — `.env`, `.env.local` and `.env.development.local`
 * all carry a `DATABASE_URL`, and Next loads `.env.local` + `.env` itself even
 * for a production build, so the app always has a database no matter what the
 * shell environment says. In CI it has none unless an `E2E_DATABASE_URL` secret
 * is configured, and those tests fail with
 * `Error: DATABASE_URL is required` from src/lib/env-validation.ts.
 *
 * So the tests ask the running server rather than guessing from env vars — the
 * only signal that is true in both places. `/api/health` answers 200 only
 * when a `SELECT 1` succeeds (503 otherwise), so a 2xx is the signal. Add the
 * secret and they start running with no code change.
 *
 * Cached per worker process: this is one extra request, not one per test.
 */
let cached: Promise<boolean> | undefined

export function databaseAvailable(request: APIRequestContext): Promise<boolean> {
  cached ??= (async () => {
    try {
      const response = await request.get('/api/health')
      return response.ok()
    } catch {
      // Health endpoint unreachable — treat as "no database" rather
      // than failing here, so the skip reason stays accurate.
      return false
    }
  })()
  return cached
}

export const NEEDS_DATABASE =
  'needs a seeded database; set the E2E_DATABASE_URL secret to run this in CI'
