'use client'
import { memo } from 'react'

import { LazyBarChart as BarChart } from '@/components/charts/lazy-charts'
import { Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { formatCompactCurrency } from '@/lib/data-formatters'
import {
  axisStyles,
  chartConfig,
  chartCssVars,
  horizontalGridProps,
  tooltipProps,
} from '@/lib/charts'
import { partnerProgramMetrics } from '@/data/partner-program-metrics'

// Real figures, derived from the 2024 partner-platform export by
// scripts/derive-partner-metrics.ts. Only tiers with actual transaction
// activity are charted — the rest carry $0 and would just be empty bars.
//
// The previous hard-coded array claimed an "ROI multiple" per tier. That is not
// derivable from this export (it carries no cost data), so it has been replaced
// with revenue per active partner, which is.
const data = partnerProgramMetrics.partnerTiers
  .filter((t) => t.revenueUsd > 0 && t.activePartners > 0)
  .map((t) => ({
    tier: t.tier,
    revenue: t.revenueUsd,
    perPartner: Math.round(t.revenueUsd / t.activePartners),
  }))
  .sort((a, b) => b.revenue - a.revenue)

const seriesColors = {
  revenue: chartCssVars.primary,
  perPartner: chartCssVars.success,
}

const PartnerTierChart = memo(function PartnerTierChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="tier" {...axisStyles} angle={-45} textAnchor="end" height={80} />
          <YAxis
            yAxisId="revenue"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <YAxis
            yAxisId="perPartner"
            orientation="right"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <Tooltip
            {...tooltipProps}
            formatter={(value, name) => {
              const safeName = String(name ?? '')
              const safeValue = Number(value ?? 0)
              if (safeName === 'revenue') return [formatCompactCurrency(safeValue), 'Revenue']
              if (safeName === 'perPartner')
                return [formatCompactCurrency(safeValue), 'Revenue / active partner']
              return [safeValue, safeName]
            }}
          />
          <Bar
            yAxisId="revenue"
            dataKey="revenue"
            fill={seriesColors.revenue}
            radius={[4, 4, 0, 0]}
            name="revenue"
          />
          <Bar
            yAxisId="perPartner"
            dataKey="perPartner"
            fill={seriesColors.perPartner}
            radius={[4, 4, 0, 0]}
            name="perPartner"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
})

PartnerTierChart.displayName = 'PartnerTierChart'

export default PartnerTierChart
