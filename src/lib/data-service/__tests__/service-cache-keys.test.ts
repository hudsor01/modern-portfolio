// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnalyticsDataService } from '../service'

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

// America/Chicago is UTC-5 (CDT) from March 14 2027 and UTC-6 (CST) in January.
const MAR_31_2300_CHICAGO = new Date('2027-04-01T04:00:00Z')
const APR_1_0030_CHICAGO = new Date('2027-04-01T05:30:00Z')
const MAR_31_2330_CHICAGO = new Date('2027-04-01T04:30:00Z')
const MAR_1_CHICAGO = new Date('2027-03-01T12:00:00Z')

const services: AnalyticsDataService[] = []
function service() {
  const s = new AnalyticsDataService()
  services.push(s)
  return s
}
afterEach(() => {
  for (const s of services.splice(0)) s.destroy()
})

describe('getGrowthData cache key', () => {
  it('regenerates when the Chicago quarter rolls over, and reuses within a quarter', async () => {
    const s = service()
    const before = await s.getGrowthData(7, true, MAR_31_2300_CHICAGO)
    expect(before.at(-1)?.quarter).toBe('Q4 2026')

    const sameQuarter = await s.getGrowthData(7, true, MAR_31_2330_CHICAGO)
    expect(sameQuarter).toBe(before)

    const after = await s.getGrowthData(7, true, APR_1_0030_CHICAGO)
    expect(after).not.toBe(before)
    expect(after.at(-1)?.quarter).toBe('Q1 2027')
  })
})

describe('getAllAnalyticsData cache key', () => {
  it('is keyed per Chicago month: same month reuses, a new month regenerates every slice', async () => {
    const s = service()
    const march = await s.getAllAnalyticsData(MAR_31_2300_CHICAGO)
    expect(await s.getAllAnalyticsData(MAR_1_CHICAGO)).toBe(march)

    const april = await s.getAllAnalyticsData(APR_1_0030_CHICAGO)
    expect(april).not.toBe(march)
    expect(april.growth.at(-1)?.quarter).toBe('Q1 2027')
    expect(march.growth.at(-1)?.quarter).toBe('Q4 2026')
    expect(april.leadTrends).not.toEqual(march.leadTrends)
  })

  it('de-duplicates concurrent callers of the same month only', async () => {
    const s = service()
    const [a, b] = await Promise.all([
      s.getAllAnalyticsData(MAR_31_2300_CHICAGO),
      s.getAllAnalyticsData(MAR_31_2330_CHICAGO),
    ])
    expect(a).toBe(b)
    const [c, d] = await Promise.all([
      s.getAllAnalyticsData(MAR_31_2300_CHICAGO),
      s.getAllAnalyticsData(APR_1_0030_CHICAGO),
    ])
    expect(c).not.toBe(d)
  })
})
