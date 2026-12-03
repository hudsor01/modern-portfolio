'use client'

import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'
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
import { customerSegmentChartData } from '../data/constants'

const formatTooltip = seriesTooltipFormatter({
  count: [(value) => value.toLocaleString(), 'Customer Count'],
  clv: [formatCompactCurrency, 'Average CLV'],
  probability: [(value) => `${value}%`, 'Engagement Probability'],
})

const CustomerSegmentChart = memo(function CustomerSegmentChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={customerSegmentChartData} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="segment" {...axisStyles} angle={-45} textAnchor="end" height={80} />
          <YAxis
            yAxisId="count"
            {...axisStyles}
            tickFormatter={(value) => `${(value / 1000).toFixed(1)}K`}
          />
          <YAxis
            yAxisId="clv"
            orientation="right"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <Tooltip
            {...tooltipProps}
            formatter={formatTooltip}
            labelFormatter={(label) => `Segment: ${label}`}
          />
          <Legend {...legendProps} />
          <Bar
            yAxisId="count"
            dataKey="count"
            fill={chartCssVars.primary}
            radius={[4, 4, 0, 0]}
            name="Customer Count"
          />
          <Bar
            yAxisId="clv"
            dataKey="clv"
            fill={chartCssVars.success}
            radius={[4, 4, 0, 0]}
            name="Average CLV"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
})

CustomerSegmentChart.displayName = 'CustomerSegmentChart'

export default CustomerSegmentChart
