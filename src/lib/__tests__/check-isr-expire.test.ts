// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isrExpireProblems } from '../../../scripts/check-isr-expire.mjs'
import { buildJobRuns, packageScript } from './_shared/ci-build-job'

/**
 * scripts/check-isr-expire.mjs (CI build job, right after check:client-bundle) fails
 * unless every ISR route in .next/prerender-manifest.json expires when it revalidates.
 * With Next's default expireTime, /projects/revenue-kpi's manifest entry read
 * `initialExpireSeconds: 31536000` and Vercel served its cache HITs with browser
 * stale-while-revalidate (AUD-03). These pin the rule on manifest fixtures and the wiring.
 */

const STATIC = { initialRevalidateSeconds: false, srcRoute: '/' }
const KPI = { initialRevalidateSeconds: 3600, initialExpireSeconds: 3600 }
const REQUIRED = {
  '/projects/revenue-kpi': KPI,
  '/projects/lead-attribution': KPI,
  '/projects/churn-retention': KPI,
}

describe('isrExpireProblems', () => {
  it('passes when every ISR route expires when it revalidates, and names what it checked', () => {
    expect(
      isrExpireProblems({
        routes: { '/': STATIC, ...REQUIRED },
        dynamicRoutes: {},
      })
    ).toEqual({
      problems: [],
      checked: ['/projects/revenue-kpi', '/projects/lead-attribution', '/projects/churn-retention'],
    })
  })

  it('fails when a required ISR route is missing from the manifest', () => {
    const { '/projects/lead-attribution': _omitted, ...rest } = REQUIRED
    const { problems } = isrExpireProblems({ routes: { '/': STATIC, ...rest } })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(
      /^\/projects\/lead-attribution: not an ISR route in the prerender manifest/
    )
  })

  it('fails when a required route is prerendered but no longer ISR', () => {
    const { problems } = isrExpireProblems({
      routes: {
        ...REQUIRED,
        '/projects/churn-retention': { initialRevalidateSeconds: false, srcRoute: '/x' },
      },
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(
      /^\/projects\/churn-retention: not an ISR route in the prerender manifest/
    )
  })

  it('fails on the AUD-03 build output (default expireTime), naming the route', () => {
    const { problems } = isrExpireProblems({
      routes: { ...REQUIRED, '/projects/revenue-kpi': { ...KPI, initialExpireSeconds: 31536000 } },
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(
      /^\/projects\/revenue-kpi: initialRevalidateSeconds 3600 but initialExpireSeconds 31536000 /
    )
  })

  it('fails on a second ISR route whose revalidate differs from the global expire', () => {
    const { problems } = isrExpireProblems({
      routes: {
        ...REQUIRED,
        '/blog/fresh': { initialRevalidateSeconds: 600, initialExpireSeconds: 3600 },
        '/tools/slow': { initialRevalidateSeconds: 7200, initialExpireSeconds: 3600 },
      },
    })
    expect(problems.map((p: string) => p.split(':')[0])).toEqual(['/blog/fresh', '/tools/slow'])
  })

  it('fails on a missing expire and on a dynamic route whose fallback expire differs', () => {
    const { problems } = isrExpireProblems({
      routes: { ...REQUIRED, '/projects/revenue-kpi': { initialRevalidateSeconds: 3600 } },
      dynamicRoutes: { '/blog/[slug]': { fallbackRevalidate: 3600, fallbackExpire: 31536000 } },
    })
    expect(problems).toEqual([
      expect.stringMatching(/^\/projects\/revenue-kpi: .* initialExpireSeconds undefined /),
      expect.stringMatching(
        /^\/blog\/\[slug\]: fallbackRevalidate 3600 but fallbackExpire 31536000 /
      ),
    ])
  })

  it('fails when the manifest has no ISR route at all (a scan of nothing proves nothing)', () => {
    const { problems } = isrExpireProblems({ routes: { '/': STATIC } })
    expect(problems).toHaveLength(4)
    expect(problems[0]).toMatch(/^no ISR route in the prerender manifest /)
    for (const route of Object.keys(REQUIRED)) {
      expect(
        problems.filter((p) =>
          p.startsWith(`${route}: not an ISR route in the prerender manifest `)
        )
      ).toHaveLength(1)
    }
  })
})

describe('wiring', () => {
  it('package.json runs the script as check:isr-expire', () => {
    expect(packageScript('check:isr-expire')).toBe('node scripts/check-isr-expire.mjs')
  })

  it('the CI build job runs it right after check:client-bundle', () => {
    const runs = buildJobRuns()
    const i = runs.indexOf('bun run check:client-bundle')
    expect(i).toBeGreaterThan(-1)
    expect(runs[i + 1]).toBe('bun run check:isr-expire')
  })
})
