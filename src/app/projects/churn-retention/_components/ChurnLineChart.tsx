'use client'
import { memo } from 'react'
import { useState, useEffect } from 'react'
import { LazyComposedChart as ComposedChart } from '@/components/charts/lazy-charts'
import {
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
  Area,
} from 'recharts'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'

type ChurnDatum = {
  month: string
  churnRate: number
}

type ChurnLineChartProps = {
  data: ChurnDatum[]
}

const ChurnLineChart = memo(function ChurnLineChart({ data }: ChurnLineChartProps) {
  const [isMounted, setIsMounted] = useState(false)

  useEffect(() => {
    setIsMounted(true)
  }, [])

  if (!isMounted) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="relative">
          <div className="w-12 h-12 border-4 border-primary/20 rounded-full" />
          <div className="absolute top-0 left-0 w-12 h-12 border-4 border-primary rounded-full animate-spin border-t-transparent" />
        </div>
      </div>
    )
  }

  const chartData = data.map((item) => ({
    month: item.month,
    churn: item.churnRate,
    retention: 100 - item.churnRate,
  }))

  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="churnGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={chartCssVars.destructive} stopOpacity={0.3} />
              <stop offset="95%" stopColor={chartCssVars.destructive} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="retentionGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={chartCssVars.success} stopOpacity={0.3} />
              <stop offset="95%" stopColor={chartCssVars.success} stopOpacity={0} />
            </linearGradient>
          </defs>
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
            domain={[0, 10]}
            ticks={[0, 2, 4, 6, 8, 10]}
            tickFormatter={(value) => `${value}%`}
          />
          <Tooltip
            {...tooltipProps}
            formatter={(value, name) => [`${Number(value ?? 0).toFixed(1)}%`, String(name ?? '')]}
          />
          <Legend {...legendProps} iconType="line" wrapperStyle={{ paddingTop: '20px' }} />
          <Area
            type="monotone"
            dataKey="churn"
            stroke="none"
            fill="url(#churnGradient)"
            fillOpacity={1}
            legendType="none"
            tooltipType="none"
          />
          <Line
            type="monotone"
            dataKey="churn"
            stroke={chartCssVars.destructive}
            strokeWidth={3}
            dot={{ fill: chartCssVars.destructive, strokeWidth: 2, r: 4 }}
            activeDot={{ r: 6, fill: chartCssVars.destructive }}
            animationDuration={1500}
            name="Churn Rate"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
})

ChurnLineChart.displayName = 'ChurnLineChart'

export default ChurnLineChart
