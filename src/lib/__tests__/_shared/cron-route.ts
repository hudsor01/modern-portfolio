import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Mock } from 'vitest'
import { expect, vi } from 'vitest'

// Shared plumbing of the two cron route tests (publish-scheduled, purge-contact-submissions).
// Every expected value (slug, path, status, body) is passed in by the test file; nothing is
// asserted here that the file does not name.

type Monitor = Mock<<T>(slug: string, cb: () => T, cfg?: unknown) => T>

// `Sentry.withMonitor` stand-in that runs the callback straight away. The test file imports it and
// hands the same instance to its mock: `vi.mock('@sentry/nextjs', async () => ({ withMonitor:
// (await import('@/lib/__tests__/_shared/cron-route')).withMonitorMock }))`.
export const withMonitorMock: Monitor = vi.fn(
  <T>(_slug: string, cb: () => T, _cfg?: unknown): T => cb()
)

// The `schedule` string `vercel.json` declares for a cron path.
function vercelCronSchedule(path: string): string | undefined {
  return (
    JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as {
      crons: { path: string; schedule: string }[]
    }
  ).crons.find((c) => c.path === path)?.schedule
}

// A request factory for the route at `path`; `auth` is the Authorization header value, if any.
export function cronRequest(path: string): (auth?: string) => Request {
  return (auth) =>
    new Request(`http://test${path}`, { headers: auth ? { authorization: auth } : {} })
}

// After one authorised call: the route ran inside exactly one Sentry monitor named `slug`
// whose crontab equals the one `vercel.json` declares for `path`.
export function expectMonitorMatchesVercel(slug: string, path: string) {
  expect(withMonitorMock).toHaveBeenCalledTimes(1)
  const [monitorSlug, , config] = withMonitorMock.mock.calls[0] as unknown as [
    string,
    unknown,
    { schedule: { type: string; value: string } },
  ]
  expect(monitorSlug).toBe(slug)
  expect(config.schedule).toEqual({ type: 'crontab', value: vercelCronSchedule(path) })
}

// An unauthenticated call must not open a Sentry check-in.
export async function expectNoCheckInWhenUnauthenticated(
  get: (request: Request) => Promise<Response>,
  request: (auth?: string) => Request
) {
  await get(request())
  expect(withMonitorMock).not.toHaveBeenCalled()
}

// The response carries exactly this status and JSON body.
export async function expectJsonResponse(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status)
  await expect(response.json()).resolves.toEqual(body)
}
