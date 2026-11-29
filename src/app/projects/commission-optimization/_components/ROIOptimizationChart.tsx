'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyLineChart as LineChart } from '@/components/charts/lazy-charts'
import { Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'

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

const ROIOptimizationChart = memo(function ROIOptimizationChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis
              dataKey="quarter"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
            />
            <YAxis
              yAxisId="roi"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${value}x`}
              domain={[0, 'dataMax + 1']}
            />
            <YAxis
              yAxisId="investment"
              orientation="right"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => formatCompactCurrency(Number(value))}
            />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name, item) => {
                const safeValue = Number(value ?? 0)
                const safeName = String(name ?? '')
                const key = String(item?.dataKey ?? '')
                if (key === 'commissionInvestment')
                  return [formatCompactCurrency(safeValue), 'Commission Investment']
                if (key === 'revenueGenerated')
                  return [formatCompactCurrency(safeValue), 'Revenue Generated']
                if (key === 'roi') return [`${safeValue}x`, 'Overall ROI']
                if (key === 'avgROI') return [`${safeValue}x`, 'Average ROI']
                if (key === 'topTierROI') return [`${safeValue}x`, 'Top Tier ROI']
                if (key === 'partnerCount') return [safeValue, 'Partner Count']
                return [safeValue, safeName]
              }}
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
      <p className="mt-4 text-center italic">
        Commission ROI optimization trends showing investment efficiency, revenue impact, and
        tier-based performance analysis across quarterly performance cycles
      </p>
    </div>
  )
})

ROIOptimizationChart.displayName = 'ROIOptimizationChart'

export default ROIOptimizationChart
