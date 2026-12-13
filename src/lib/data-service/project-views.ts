/**
 * Pure mappers from analytics service slices to the primitive props the two
 * case-study content components use (HYD-06, D-01/D-03). Server pages call these
 * and pass the result across the RSC boundary, so no Date, function or icon may
 * appear in the output. The KPI arrays, ProjectJsonLd and ProjectPageLayout stay in
 * the PageContent files because the copy-sourcing guards read them there.
 */
import type { ChurnAnalyticsData, LeadAttributionData, LeadTrendData } from '@/types/analytics'

export type LeadAttributionView = {
  leadSources: { name: string; value: number; growth?: string }[]
  conversionSources: { source: string; conversions: number; conversion_rate: number }[]
  trendData: { month: string; leads: number; conversions: number }[]
}

export type ChurnMonthView = {
  month: string
  churnRate: number
  retained: number
  churned: number
}

export function toLeadAttributionView(
  attribution: LeadAttributionData[],
  trends: LeadTrendData[]
): LeadAttributionView {
  return {
    leadSources: attribution.map((item) => ({
      name: item.channel,
      value: item.leads,
      ...(item.conversion_rate ? { growth: `+${item.conversion_rate.toFixed(1)}%` } : {}),
    })),
    conversionSources: attribution.map((item) => ({
      source: item.channel,
      conversions: item.closed,
      conversion_rate: item.conversion_rate / 100,
    })),
    trendData: trends.map((item) => ({
      month: item.month,
      leads: item.leads,
      conversions: item.conversions,
    })),
  }
}

export function toChurnView(churn: ChurnAnalyticsData[]): ChurnMonthView[] {
  return churn.map((item) => ({
    month: item.month,
    churnRate: item.churn_rate,
    retained: item.retained_partners,
    churned: item.churned_partners,
  }))
}
