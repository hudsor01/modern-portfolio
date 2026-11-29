'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'
import { CHART_BOX } from '@/components/charts/chart-skeleton'
import { cn } from '@/lib/utils'

import { LazyLineChart as LineChart } from '@/components/charts/lazy-charts'
import { Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'

// Revenue overview data showing multi-channel performance
const data = [
  {
    month: 'Jan',
    direct: 2100000,
    partners: 980000,
    marketing: 450000,
    total: 3530000,
    target: 3200000,
  },
  {
    month: 'Feb',
    direct: 2250000,
    partners: 1120000,
    marketing: 520000,
    total: 3890000,
    target: 3400000,
  },
  {
    month: 'Mar',
    direct: 2400000,
    partners: 1280000,
    marketing: 580000,
    total: 4260000,
    target: 3600000,
  },
  {
    month: 'Apr',
    direct: 2350000,
    partners: 1450000,
    marketing: 620000,
    total: 4420000,
    target: 3800000,
  },
  {
    month: 'May',
    direct: 2600000,
    partners: 1620000,
    marketing: 680000,
    total: 4900000,
    target: 4000000,
  },
  {
    month: 'Jun',
    direct: 2750000,
    partners: 1780000,
    marketing: 740000,
    total: 5270000,
    target: 4200000,
  },
  {
    month: 'Jul',
    direct: 2850000,
    partners: 1920000,
    marketing: 780000,
    total: 5550000,
    target: 4400000,
  },
  {
    month: 'Aug',
    direct: 2950000,
    partners: 2080000,
    marketing: 820000,
    total: 5850000,
    target: 4600000,
  },
]

// One distinct paint per series; destructive is the target line (the miss threshold).
const seriesColors = {
  direct: chartCssVars.chart1,
  partners: chartCssVars.chart2,
  marketing: chartCssVars.chart4,
  total: chartCssVars.chart3,
  target: chartCssVars.destructive,
}

const RevenueOverviewChart = memo(function RevenueOverviewChart() {
  return (
    <div className={cn(CHART_BOX.md, 'flex flex-col')}>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis
              dataKey="month"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
            />
            <YAxis
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => formatCompactCurrency(Number(value))}
            />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name, item) => {
                const safeName = String(name ?? '')
                const key = String(item?.dataKey ?? '')
                const safeValue = Number(value ?? 0)
                const labels: Record<string, string> = {
                  direct: 'Direct Sales',
                  partners: 'Partner Channel',
                  marketing: 'Marketing Driven',
                  total: 'Total Revenue',
                  target: 'Target',
                }
                return [formatCompactCurrency(safeValue), labels[key] || safeName]
              }}
            />
            <Legend {...legendProps} />
            <Line
              type="monotone"
              dataKey="direct"
              stroke={seriesColors.direct}
              strokeWidth={3}
              dot={{ fill: seriesColors.direct, strokeWidth: 2, r: 4 }}
              name="Direct Sales"
            />
            <Line
              type="monotone"
              dataKey="partners"
              stroke={seriesColors.partners}
              strokeWidth={3}
              dot={{ fill: seriesColors.partners, strokeWidth: 2, r: 4 }}
              name="Partner Channel"
            />
            <Line
              type="monotone"
              dataKey="marketing"
              stroke={seriesColors.marketing}
              strokeWidth={3}
              dot={{ fill: seriesColors.marketing, strokeWidth: 2, r: 4 }}
              name="Marketing Driven"
            />
            <Line
              type="monotone"
              dataKey="total"
              stroke={seriesColors.total}
              strokeWidth={4}
              dot={{ fill: seriesColors.total, strokeWidth: 2, r: 6 }}
              name="Total Revenue"
            />
            <Line
              type="monotone"
              dataKey="target"
              stroke={seriesColors.target}
              strokeWidth={3}
              dot={{ fill: seriesColors.target, strokeWidth: 2, r: 4 }}
              strokeDasharray="5 5"
              name="Target"
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        Multi-channel revenue performance tracking showing 34.2% YoY growth with consistent target
        outperformance
      </p>
    </div>
  )
})

RevenueOverviewChart.displayName = 'RevenueOverviewChart'

export default RevenueOverviewChart
