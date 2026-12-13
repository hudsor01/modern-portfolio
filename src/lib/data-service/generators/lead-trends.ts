import { createSeededRandom } from '@/lib/seeded-random'
import type { LeadTrendData } from '@/types/analytics'
import { displayMonthStarts } from './base'

export function generateLeadTrendData(
  monthsCount: number = 12,
  rng: () => number = createSeededRandom('lead-trends'),
  now: Date = new Date()
): LeadTrendData[] {
  const data: LeadTrendData[] = []
  const baseLeads = 950
  const baseConversionRate = 0.12
  const monthStarts = displayMonthStarts(monthsCount, now)

  for (const date of monthStarts) {
    const monthName = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
    const seasonalFactor = 1 + Math.sin((date.getUTCMonth() * Math.PI) / 6) * 0.15
    const leads = Math.floor(baseLeads * seasonalFactor * (0.85 + rng() * 0.3))
    const conversionRate = baseConversionRate + (rng() - 0.5) * 0.04
    const conversions = Math.floor(leads * Math.max(0.05, conversionRate))

    data.unshift({
      id: `lead-trend-${date.getTime()}`,
      timestamp: date,
      source: 'generated',
      month: monthName,
      leads,
      conversions,
      conversion_rate: Math.round((conversions / Math.max(leads, 1)) * 1000) / 10,
      metadata: {
        seasonal_factor: seasonalFactor,
      },
    })
  }

  return data
}
