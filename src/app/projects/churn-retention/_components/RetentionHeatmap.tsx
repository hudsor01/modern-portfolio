'use client'
import { memo } from 'react'
import { ChartMountSpinner, useMounted } from '@/components/charts/mount-spinner'
import { LazyBarChart as BarChart } from '@/components/charts/lazy-charts'
import { Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, CartesianGrid } from 'recharts'
import {
  axisStyles,
  chartCssVars,
  horizontalGridProps,
  legendProps,
  tooltipProps,
} from '@/lib/charts'

type ChurnDatum = {
  month: string
  retained: number
  churned: number
}

type RetentionHeatmapProps = {
  data: ChurnDatum[]
}

const RetentionHeatmap = memo(function RetentionHeatmap({ data }: RetentionHeatmapProps) {
  const isMounted = useMounted()

  if (!isMounted) {
    return <ChartMountSpinner />
  }

  const chartData = data.slice(-6).map((item) => ({
    month: item.month,
    retained: parseFloat(((item.retained / (item.retained + item.churned)) * 100).toFixed(1)),
    churned: parseFloat(((item.churned / (item.retained + item.churned)) * 100).toFixed(1)),
  }))

  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="month" {...axisStyles} />
          <YAxis
            {...axisStyles}
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(value) => `${value}%`}
          />
          <Tooltip {...tooltipProps} formatter={(value) => `${Number(value ?? 0).toFixed(1)}%`} />
          <Legend {...legendProps} iconType="rect" wrapperStyle={{ paddingTop: '20px' }} />
          <Bar
            dataKey="retained"
            name="Retained"
            stackId="a"
            fill={chartCssVars.success}
            radius={[0, 0, 0, 0]}
            animationDuration={1500}
          />
          <Bar
            dataKey="churned"
            name="Churned"
            stackId="a"
            fill={chartCssVars.destructive}
            radius={[8, 8, 0, 0]}
            animationDuration={1500}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
})

RetentionHeatmap.displayName = 'RetentionHeatmap'

export default RetentionHeatmap
