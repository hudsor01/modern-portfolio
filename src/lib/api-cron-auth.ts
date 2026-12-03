import 'server-only'
import { NextResponse } from 'next/server'
import { env } from '@/lib/env-validation'
import { timingSafeEqualString } from '@/lib/timing-safe-equal'

/**
 * Vercel Cron bearer check shared by the `/api/cron/*` routes.
 *
 * Contract: when a `CRON_SECRET` environment variable is set, Vercel sends
 * `Authorization: Bearer <CRON_SECRET>` on every cron invocation
 * (https://vercel.com/docs/cron-jobs/manage-cron-jobs). The token is compared
 * with the repo's constant-time helper, like ADMIN_API_TOKEN and
 * METRICS_API_TOKEN.
 *
 * Fails closed: with no CRON_SECRET configured every request gets the 401.
 * The 401 is identical whether the secret is unset or the token is wrong, and
 * carries `Cache-Control: no-store` like the routes' 200s, so no cache keeps a
 * cron response of either kind.
 * Returns null when the request is authorized, so a route can
 * `if (unauthorized) return unauthorized` before doing any work. It never logs
 * and never creates a Sentry check-in; routes start their monitor only after
 * this returns null.
 *
 * Used by /api/cron/publish-scheduled and /api/cron/purge-contact-submissions.
 */
export function authorizeCronRequest(request: Request): NextResponse | null {
  const cronSecret = env.CRON_SECRET
  const header = request.headers.get('authorization') ?? ''
  const provided = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? ''

  if (!cronSecret || !timingSafeEqualString(provided, cronSecret)) {
    // Deliberately terse and identical for "not configured" and "wrong token" —
    // a distinguishable response would confirm whether the secret is set.
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  return null
}
