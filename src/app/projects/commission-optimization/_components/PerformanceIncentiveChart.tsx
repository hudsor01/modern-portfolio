'use client'
import { memo } from 'react'

import { LazyBarChart as BarChart } from '@/components/charts/lazy-charts'
import { Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import {
  axisStyles,
  chartConfig,
  chartCssVars,
  horizontalGridProps,
  legendProps,
  tooltipProps,
} from '@/lib/charts'
import { seriesTooltipFormatter } from '@/components/charts/series-tooltip'
import { formatCompactCurrency } from '@/lib/data-formatters'

// Performance incentive program data
const data = [
  {
    program: 'Q1 Sales Accelerator',
    participants: 34,
    budget: 45000,
    payout: 38750,
    effectiveness: 86.1,
    avgBonus: 1140,
    performanceLift: 28.4,
  },
  {
    program: 'New Customer Bonus',
    participants: 28,
    budget: 35000,
    payout: 31200,
    effectiveness: 89.1,
    avgBonus: 1114,
    performanceLift: 42.3,
  },
  {
    program: 'Product Mix Incentive',
    participants: 41,
    budget: 28000,
    payout: 24680,
    effectiveness: 88.1,
    avgBonus: 602,
    performanceLift: 19.7,
  },
  {
    program: 'Territory Expansion',
    participants: 15,
    budget: 22000,
    payout: 18900,
    effectiveness: 85.9,
    avgBonus: 1260,
    performanceLift: 35.6,
  },
]

const seriesColors = {
  payout: chartCssVars.success,
  budget: chartCssVars.primary,
  effectiveness: chartCssVars.warning,
}

const formatTooltip = seriesTooltipFormatter({
  budget: [formatCompactCurrency, 'Budget'],
  payout: [formatCompactCurrency, 'Payout'],
  effectiveness: [(value) => `${value}%`, 'Effectiveness'],
  avgBonus: [formatCompactCurrency, 'Avg Bonus'],
  performanceLift: [(value) => `${value}%`, 'Performance Lift'],
  participants: [(value) => value, 'Participants'],
})

const PerformanceIncentiveChart = memo(function PerformanceIncentiveChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="program" {...axisStyles} angle={-45} textAnchor="end" height={80} />
          <YAxis
            yAxisId="budget"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <YAxis
            yAxisId="effectiveness"
            orientation="right"
            {...axisStyles}
            tickFormatter={(value) => `${value}%`}
          />
          <Tooltip
            {...tooltipProps}
            formatter={formatTooltip}
            labelFormatter={(label) => `${label} Program`}
          />
          <Legend
            {...legendProps}
            wrapperStyle={{
              paddingTop: '20px',
              fontSize: '12px',
            }}
          />
          <Bar
            yAxisId="budget"
            dataKey="budget"
            fill={seriesColors.budget}
            radius={[4, 4, 0, 0]}
            name="Budget"
          />
          <Bar
            yAxisId="budget"
            dataKey="payout"
            fill={seriesColors.payout}
            radius={[4, 4, 0, 0]}
            name="Payout"
          />
          <Bar
            yAxisId="effectiveness"
            dataKey="effectiveness"
            fill={seriesColors.effectiveness}
            radius={[4, 4, 0, 0]}
            name="Effectiveness"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
})

PerformanceIncentiveChart.displayName = 'PerformanceIncentiveChart'

export default PerformanceIncentiveChart
