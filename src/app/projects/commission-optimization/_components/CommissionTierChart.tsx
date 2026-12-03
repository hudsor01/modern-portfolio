'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyComposedChart as ComposedChart } from '@/components/charts/lazy-charts'
import {
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts'
import {
  axisStyles,
  chartConfig,
  chartCssVars,
  horizontalGridProps,
  legendProps,
  tooltipProps,
} from '@/lib/charts'
import { seriesTooltipFormatter } from '@/components/charts/series-tooltip'

// Commission tier performance data
const data = [
  {
    tier: 'Elite',
    partners: 8,
    commissionRate: 28.0,
    totalEarnings: 89600,
    avgEarnings: 11200,
    roi: 4.2,
    performanceBonus: 15.0,
    retentionRate: 95.0,
    satisfactionScore: 96.5,
  },
  {
    tier: 'Premium',
    partners: 12,
    commissionRate: 25.0,
    totalEarnings: 67800,
    avgEarnings: 5650,
    roi: 3.8,
    performanceBonus: 10.0,
    retentionRate: 92.0,
    satisfactionScore: 94.2,
  },
  {
    tier: 'Standard',
    partners: 19,
    commissionRate: 20.0,
    totalEarnings: 45600,
    avgEarnings: 2400,
    roi: 3.2,
    performanceBonus: 5.0,
    retentionRate: 87.0,
    satisfactionScore: 89.1,
  },
  {
    tier: 'Growth',
    partners: 8,
    commissionRate: 15.0,
    totalEarnings: 15450,
    avgEarnings: 1931,
    roi: 2.1,
    performanceBonus: 0,
    retentionRate: 78.0,
    satisfactionScore: 82.4,
  },
]

// One distinct chart token per series; none of these is a loss, so no destructive.
const seriesColors = {
  earnings: chartCssVars.chart2,
  commissionRate: chartCssVars.chart3,
  retention: chartCssVars.chart1,
  satisfaction: chartCssVars.chart4,
}

const formatTooltip = seriesTooltipFormatter({
  totalEarnings: [formatCompactCurrency, 'Total Earnings'],
  avgEarnings: [formatCompactCurrency, 'Avg Earnings'],
  commissionRate: [(value) => `${value}%`, 'Commission Rate'],
  roi: [(value) => `${value}x`, 'ROI'],
  retentionRate: [(value) => `${value}%`, 'Retention Rate'],
  satisfactionScore: [(value) => `${value}%`, 'Satisfaction Score'],
  performanceBonus: [(value) => `${value}%`, 'Performance Bonus'],
  partners: [(value) => value, 'Partner Count'],
})

const CommissionTierChart = memo(function CommissionTierChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="tier" {...axisStyles} />
          <YAxis
            yAxisId="earnings"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <YAxis
            yAxisId="percentage"
            orientation="right"
            {...axisStyles}
            tickFormatter={(value) => `${value}%`}
            domain={[0, 100]}
          />
          <Tooltip
            {...tooltipProps}
            formatter={formatTooltip}
            labelFormatter={(label) => `${label} Tier Performance`}
          />
          <Legend
            {...legendProps}
            wrapperStyle={{
              paddingTop: '20px',
              fontSize: '12px',
            }}
          />
          <Bar
            yAxisId="earnings"
            dataKey="totalEarnings"
            fill={seriesColors.earnings}
            radius={[4, 4, 0, 0]}
            name="Total Earnings"
          />
          <Line
            yAxisId="percentage"
            type="monotone"
            dataKey="retentionRate"
            stroke={seriesColors.retention}
            strokeWidth={3}
            dot={{ fill: seriesColors.retention, strokeWidth: 2, r: 6 }}
            activeDot={{ r: 8, stroke: seriesColors.retention, strokeWidth: 2 }}
            name="Retention Rate"
          />
          <Line
            yAxisId="percentage"
            type="monotone"
            dataKey="satisfactionScore"
            stroke={seriesColors.satisfaction}
            strokeWidth={2}
            strokeDasharray="5 5"
            dot={{ fill: seriesColors.satisfaction, strokeWidth: 2, r: 4 }}
            name="Satisfaction Score"
          />
          <Line
            yAxisId="percentage"
            type="monotone"
            dataKey="commissionRate"
            stroke={seriesColors.commissionRate}
            strokeWidth={2}
            strokeDasharray="8 3"
            dot={{ fill: seriesColors.commissionRate, strokeWidth: 2, r: 4 }}
            name="Commission Rate"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
})

CommissionTierChart.displayName = 'CommissionTierChart'

export default CommissionTierChart
