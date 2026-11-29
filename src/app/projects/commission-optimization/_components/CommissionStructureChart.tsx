'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyBarChart as BarChart } from '@/components/charts/lazy-charts'
import { Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { chartCssVars, tooltipProps } from '@/lib/charts'

// Commission structure data by tier
const data = [
  {
    tier: 'Elite',
    partners: 8,
    commissionRate: 28.0,
    totalEarnings: 89600,
    avgEarnings: 11200,
    performanceBonus: 15.0,
  },
  {
    tier: 'Premium',
    partners: 12,
    commissionRate: 25.0,
    totalEarnings: 67800,
    avgEarnings: 5650,
    performanceBonus: 10.0,
  },
  {
    tier: 'Standard',
    partners: 19,
    commissionRate: 20.0,
    totalEarnings: 45600,
    avgEarnings: 2400,
    performanceBonus: 5.0,
  },
  {
    tier: 'Growth',
    partners: 8,
    commissionRate: 15.0,
    totalEarnings: 15450,
    avgEarnings: 1931,
    performanceBonus: 0,
  },
]

const seriesColors = {
  earnings: chartCssVars.success,
  commissionRate: chartCssVars.primary,
}

const CommissionStructureChart = memo(function CommissionStructureChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis
              dataKey="tier"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
            />
            <YAxis
              yAxisId="earnings"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => formatCompactCurrency(Number(value))}
            />
            <YAxis
              yAxisId="rate"
              orientation="right"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${value}%`}
            />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name) => {
                const safeValue = Number(value ?? 0)
                const safeName = String(name ?? '')
                if (safeName === 'totalEarnings')
                  return [formatCompactCurrency(safeValue), 'Total Earnings']
                if (safeName === 'avgEarnings')
                  return [formatCompactCurrency(safeValue), 'Avg Earnings']
                if (safeName === 'commissionRate') return [`${safeValue}%`, 'Commission Rate']
                if (safeName === 'performanceBonus') return [`${safeValue}%`, 'Performance Bonus']
                if (safeName === 'partners') return [safeValue, 'Partner Count']
                return [safeValue, safeName]
              }}
              labelFormatter={(label) => `${label} Partners`}
            />
            <Bar
              yAxisId="earnings"
              dataKey="totalEarnings"
              fill={seriesColors.earnings}
              radius={[4, 4, 0, 0]}
              name="totalEarnings"
            />
            <Bar
              yAxisId="rate"
              dataKey="commissionRate"
              fill={seriesColors.commissionRate}
              radius={[4, 4, 0, 0]}
              name="commissionRate"
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        Commission tier structure showing earnings distribution and rate optimization across partner
        performance levels
      </p>
    </div>
  )
})

CommissionStructureChart.displayName = 'CommissionStructureChart'

export default CommissionStructureChart
