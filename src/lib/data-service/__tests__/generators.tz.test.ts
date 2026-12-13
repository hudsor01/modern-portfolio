// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASE_METRICS } from '../generators/base'
import { generateChurnData } from '../generators/churn'
import { generateGrowthData } from '../generators/growth'
import { generateLeadTrendData } from '../generators/lead-trends'
import { generateYearOverYearData } from '../generators/year-over-year'

afterEach(() => vi.useRealTimers())

describe('generators use the America/Chicago calendar', () => {
  it('labels periods from Sept 30 Chicago time when UTC is already Oct 1', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-01T03:00:00Z'))
    const growth = generateGrowthData(BASE_METRICS)
    expect(growth[growth.length - 1]?.quarter).toBe('Q2 2026')
    const churn = generateChurnData(BASE_METRICS)
    expect(churn[churn.length - 1]?.month).toBe('Sep 2026')
    const leads = generateLeadTrendData()
    expect(leads[leads.length - 1]?.month).toBe('Sep')
  })

  it('takes the month window from an injected now, without fake timers', () => {
    const last = <T extends { month: string }>(rows: T[]) => rows[rows.length - 1]?.month
    const sep = new Date('2026-10-01T03:00:00Z')
    const oct = new Date('2026-10-01T06:00:00Z')
    expect(last(generateChurnData(BASE_METRICS, 12, undefined, sep))).toBe('Sep 2026')
    expect(last(generateChurnData(BASE_METRICS, 12, undefined, oct))).toBe('Oct 2026')
    expect(last(generateLeadTrendData(12, undefined, sep))).toBe('Sep')
    expect(last(generateLeadTrendData(12, undefined, oct))).toBe('Oct')
    expect(generateChurnData(BASE_METRICS, 12, undefined, sep)).toEqual(
      generateChurnData(BASE_METRICS, 12, undefined, sep)
    )
  })

  it('moves the growth series to Q3 2026 once Chicago reaches Oct 1', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-01T06:00:00Z'))
    const growth = generateGrowthData(BASE_METRICS)
    expect(growth[growth.length - 1]?.quarter).toBe('Q3 2026')
  })

  it('uses Dec 31 2026 as the latest year when UTC is already 2027', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-01T03:00:00Z'))
    const yoy = generateYearOverYearData(BASE_METRICS)
    const last = yoy[yoy.length - 1]
    expect(last?.year).toBe(2026)
    expect(last?.id).toBe('yoy-2026')
    expect(last?.timestamp.toISOString().startsWith('2026-12-31')).toBe(true)
  })
})
