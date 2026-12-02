'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyLineChart as LineChart } from '@/components/charts/lazy-charts'
import { Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import {
  axisStyles,
  chartConfig,
  chartCssVars,
  horizontalGridProps,
  legendProps,
  tooltipProps,
} from '@/lib/charts'
import { seriesTooltipFormatter } from '@/components/charts/series-tooltip'

// ROI optimization data showing commission investment efficiency
const data = [
  {
    quarter: 'Q1 2024',
    commissionInvestment: 62000,
    revenueGenerated: 278000,
    roi: 4.48,
    partnerCount: 42,
    avgROI: 3.2,
    topTierROI: 5.8,
  },
  {
    quarter: 'Q2 2024',
    commissionInvestment: 58500,
    revenueGenerated: 295000,
    roi: 5.04,
    partnerCount: 44,
    avgROI: 3.6,
    topTierROI: 6.2,
  },
  {
    quarter: 'Q3 2024',
    commissionInvestment: 65200,
    revenueGenerated: 324000,
    roi: 4.97,
    partnerCount: 47,
    avgROI: 3.8,
    topTierROI: 6.1,
  },
  {
    quarter: 'Q4 2024',
    commissionInvestment: 68300,
    revenueGenerated: 356000,
    roi: 5.21,
    partnerCount: 47,
    avgROI: 4.2,
    topTierROI: 6.7,
  },
]

const seriesColors = {
  roi: chartCssVars.success,
  avgROI: chartCssVars.primary,
  topTierROI: chartCssVars.warning,
}

const formatTooltip = seriesTooltipFormatter({
  commissionInvestment: [formatCompactCurrency, 'Commission Investment'],
  revenueGenerated: [formatCompactCurrency, 'Revenue Generated'],
  roi: [(value) => `${value}x`, 'Overall ROI'],
  avgROI: [(value) => `${value}x`, 'Average ROI'],
  topTierROI: [(value) => `${value}x`, 'Top Tier ROI'],
  partnerCount: [(value) => value, 'Partner Count'],
})

const ROIOptimizationChart = memo(function ROIOptimizationChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="quarter" {...axisStyles} />
          <YAxis
            yAxisId="roi"
            {...axisStyles}
            tickFormatter={(value) => `${value}x`}
            domain={[0, 'dataMax + 1']}
          />
          <YAxis
            yAxisId="investment"
            orientation="right"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <Tooltip
            {...tooltipProps}
            formatter={formatTooltip}
            labelFormatter={(label) => `${label} Performance`}
          />
          <Legend
            {...legendProps}
            wrapperStyle={{
              paddingTop: '20px',
              fontSize: '12px',
            }}
          />
          <Line
            yAxisId="roi"
            type="monotone"
            dataKey="roi"
            stroke={seriesColors.roi}
            strokeWidth={3}
            dot={{ fill: seriesColors.roi, strokeWidth: 2, r: 6 }}
            activeDot={{ r: 8, stroke: seriesColors.roi, strokeWidth: 2 }}
            name="Overall ROI"
          />
          <Line
            yAxisId="roi"
            type="monotone"
            dataKey="avgROI"
            stroke={seriesColors.avgROI}
            strokeWidth={2}
            strokeDasharray="5 5"
            dot={{ fill: seriesColors.avgROI, strokeWidth: 2, r: 4 }}
            name="Average ROI"
          />
          <Line
            yAxisId="roi"
            type="monotone"
            dataKey="topTierROI"
            stroke={seriesColors.topTierROI}
            strokeWidth={2}
            strokeDasharray="8 3"
            dot={{ fill: seriesColors.topTierROI, strokeWidth: 2, r: 4 }}
            name="Top Tier ROI"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
})

ROIOptimizationChart.displayName = 'ROIOptimizationChart'

export default ROIOptimizationChart
