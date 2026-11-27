'use client'

import { ChartContainer } from '@/components/ui/chart-container'
import {
  ChartFrame,
  ChartTooltip,
  ChartTooltipContent,
  type ChartThemeConfig,
} from '@/components/ui/chart'
import { LazyAreaChart as AreaChart } from '@/components/charts/lazy-charts'
import { Area, XAxis, YAxis, CartesianGrid } from 'recharts'
import { chartCssVars } from '@/lib/charts'
import { formatCompactCurrency } from '@/lib/data-formatters'
import { deriveRevenueTrendTitle } from './chart-titles'

const chartConfig = {
  revenue: {
    label: 'Revenue',
    color: chartCssVars.primary,
  },
} satisfies ChartThemeConfig

type RevenueBarChartProps = {
  data: Array<{ label: string; revenue: number }>
}

export default function RevenueBarChart({ data }: RevenueBarChartProps) {
  const chartData = (() => {
    if (!data || data.length === 0) return []
    return data.map((period) => ({
      name: period.label,
      revenue: period.revenue,
    }))
  })()

  const title = deriveRevenueTrendTitle(chartData.map((d) => d.name))

  if (!chartData.length) {
    return (
      <ChartContainer title={title} description="No data available" size="auto" headingLevel={2}>
        {null}
      </ChartContainer>
    )
  }

  return (
    <ChartContainer
      title={title}
      description="Revenue trend across the reported periods"
      size="md"
      headingLevel={2}
    >
      <ChartFrame config={chartConfig} className="aspect-auto h-full w-full">
        <AreaChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
          <defs>
            <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={chartCssVars.primary} stopOpacity={0.4} />
              <stop offset="95%" stopColor={chartCssVars.primary} stopOpacity={0.05} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartCssVars.grid} />
          <XAxis
            dataKey="name"
            interval="equidistantPreserveStart"
            minTickGap={16}
            stroke={chartCssVars.axis}
            tick={{ fill: chartCssVars.axis, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke={chartCssVars.axis}
            tick={{ fill: chartCssVars.axis, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value, name) => (
                  <span>
                    {name}: {formatCompactCurrency(Number(value))}
                  </span>
                )}
              />
            }
            cursor={{ stroke: chartCssVars.primary, strokeOpacity: 0.3 }}
          />
          <Area
            type="monotone"
            dataKey="revenue"
            name="Revenue"
            stroke={chartCssVars.primary}
            strokeWidth={2}
            fill="url(#revenueGradient)"
          />
        </AreaChart>
      </ChartFrame>
    </ChartContainer>
  )
}
