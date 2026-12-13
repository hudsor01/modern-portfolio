// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { acceptableLeadTrendMonthWindows } from '../../../../e2e/_helpers/months'
import { AnalyticsDataService } from '../service'
import { toChurnView, toLeadAttributionView } from '../project-views'

vi.mock('@/lib/logger', async () =>
  (await import('../../__tests__/_api-fixtures')).silentLoggerModule()
)

const now = new Date('2026-12-13T18:00:00Z')

function hasDateOrFunction(value: unknown): boolean {
  if (value instanceof Date || typeof value === 'function') return true
  if (value && typeof value === 'object') return Object.values(value).some(hasDateOrFunction)
  return false
}

async function slices() {
  const service = new AnalyticsDataService()
  const attribution = await service.getLeadAttributionData(false)
  const trends = await service.getLeadTrendData(12, false, now)
  const churn = await service.getChurnData(12, false, now)
  service.destroy()
  return { attribution, trends, churn }
}

describe('toLeadAttributionView', () => {
  it('maps the 7 channels and 12 months with the client transform rules', async () => {
    const { attribution, trends } = await slices()
    const view = toLeadAttributionView(attribution, trends)
    expect(view.leadSources).toHaveLength(7)
    expect(view.conversionSources).toHaveLength(7)
    expect(view.trendData).toHaveLength(12)
    expect(view.leadSources).toEqual(
      attribution.map((i) => {
        const base = { name: i.channel, value: i.leads }
        return i.conversion_rate ? { ...base, growth: `+${i.conversion_rate.toFixed(1)}%` } : base
      })
    )
    expect(view.conversionSources).toEqual(
      attribution.map((i) => ({
        source: i.channel,
        conversions: i.closed,
        conversion_rate: i.conversion_rate / 100,
      }))
    )
    expect(view.trendData.map((t) => t.month)).toEqual(acceptableLeadTrendMonthWindows(now)[0])
    for (const row of view.conversionSources) expect('icon' in row).toBe(false)
  })

  it('omits growth when the rate is 0 and survives a JSON round trip', async () => {
    const { attribution, trends } = await slices()
    const zero = attribution.map((a, i) => (i === 0 ? { ...a, conversion_rate: 0 } : a))
    const view = toLeadAttributionView(zero, trends)
    expect('growth' in (view.leadSources[0] ?? {})).toBe(false)
    expect(JSON.parse(JSON.stringify(view))).toEqual(view)
    expect(hasDateOrFunction(view)).toBe(false)
  })
})

describe('toChurnView', () => {
  it('maps 12 months oldest first', async () => {
    const { churn } = await slices()
    const view = toChurnView(churn)
    expect(view).toEqual(
      churn.map((i) => ({
        month: i.month,
        churnRate: i.churn_rate,
        retained: i.retained_partners,
        churned: i.churned_partners,
      }))
    )
    expect(view).toHaveLength(12)
    expect(view[view.length - 1]?.month).toBe('Dec 2026')
    expect(view[0]?.month).toBe('Jan 2026')
    expect(JSON.parse(JSON.stringify(view))).toEqual(view)
    expect(hasDateOrFunction(view)).toBe(false)
  })
})
