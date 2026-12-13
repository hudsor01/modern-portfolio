#!/usr/bin/env node
/**
 * check-isr-expire.mjs — every ISR route expires when it revalidates.
 *
 * WHY THIS EXISTS
 * `/projects/revenue-kpi`, `/projects/lead-attribution` and `/projects/churn-retention`
 * are ISR (`revalidate = 3600`). With Next's default
 * `expireTime` (31536000) the build recorded `initialExpireSeconds: 31536000`, and
 * Vercel served that route's cache HITs with Next's own
 * `s-maxage=3600, stale-while-revalidate=31532400`, overriding the
 * /(projects|blog|tools) header rule and handing browsers the stale-while-revalidate
 * the cache policy forbids (AUD-03, HDR-01). `expireTime` in next.config.js is one
 * global knob: it only removes that header when it equals the route's `revalidate`,
 * so a future ISR route with another `revalidate` would bring the bug back (and one
 * above `expireTime` would have its cache life cut short). A local server always
 * lets the header rule win, so no e2e test can see this; the build output can.
 *
 * WHAT IT CHECKS (after `bun run build`)
 * `.next/prerender-manifest.json`: every prerendered route with a numeric
 * `initialRevalidateSeconds` has `initialExpireSeconds` equal to it, and every
 * dynamic route with a numeric `fallbackRevalidate` has `fallbackExpire` equal to
 * it. It also fails when any of the three required routes is not ISR in the manifest
 * (and on a manifest with no ISR route at all: the format changed, so the check
 * would prove nothing).
 *
 * Usage: node scripts/check-isr-expire.mjs [projectRoot]
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const REQUIRED_ISR_ROUTES = [
  '/projects/revenue-kpi',
  '/projects/lead-attribution',
  '/projects/churn-retention',
]

/**
 * Problems in a parsed prerender manifest, and the ISR routes it checked.
 * @param {{ routes?: Record<string, Record<string, unknown>>, dynamicRoutes?: Record<string, Record<string, unknown>> }} manifest
 */
export function isrExpireProblems(manifest) {
  const problems = []
  const checked = []
  const pairs = [
    [manifest.routes ?? {}, 'initialRevalidateSeconds', 'initialExpireSeconds'],
    [manifest.dynamicRoutes ?? {}, 'fallbackRevalidate', 'fallbackExpire'],
  ]
  for (const [routes, revalidateKey, expireKey] of pairs) {
    for (const [path, route] of Object.entries(routes)) {
      const revalidate = route[revalidateKey]
      if (typeof revalidate !== 'number') continue
      checked.push(path)
      const expire = route[expireKey]
      if (expire !== revalidate) {
        problems.push(
          `${path}: ${revalidateKey} ${revalidate} but ${expireKey} ${expire} (Vercel cache HITs would send browsers stale-while-revalidate; set expireTime in next.config.js to ${revalidate})`
        )
      }
    }
  }
  if (checked.length === 0) {
    problems.push(
      'no ISR route in the prerender manifest (the case-study pages revalidate hourly): the manifest format changed, so nothing was checked'
    )
  }
  for (const route of REQUIRED_ISR_ROUTES) {
    if (!checked.includes(route)) {
      problems.push(
        `${route}: not an ISR route in the prerender manifest (it must revalidate hourly; see its page.tsx)`
      )
    }
  }
  return { problems, checked }
}

function main(root) {
  const file = join(root, '.next', 'prerender-manifest.json')
  if (!existsSync(file)) {
    console.error(`check-isr-expire: no ${file}; run \`bun run build\` first.`)
    return 1
  }
  const { problems, checked } = isrExpireProblems(JSON.parse(readFileSync(file, 'utf8')))
  if (problems.length > 0) {
    console.error(`check-isr-expire: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`)
    return 1
  }
  console.log(`check-isr-expire: expire equals revalidate on ${checked.join(', ')}`)
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main(process.argv[2] ?? process.cwd()))
}
