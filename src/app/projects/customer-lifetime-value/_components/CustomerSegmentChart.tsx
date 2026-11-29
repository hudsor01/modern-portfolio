'use client'

import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'
import { LazyBarChart as BarChart } from '@/components/charts/lazy-charts'
import { Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'
import { customerSegmentChartData } from '../data/constants'

const CustomerSegmentChart = memo(function CustomerSegmentChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={customerSegmentChartData}
            margin={{ top: 20, right: 30, left: 20, bottom: 20 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis
              dataKey="segment"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              angle={-45}
              textAnchor="end"
              height={80}
            />
            <YAxis
              yAxisId="count"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${(value / 1000).toFixed(1)}K`}
            />
            <YAxis
              yAxisId="clv"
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
                if (key === 'count') return [safeValue.toLocaleString(), 'Customer Count']
                if (key === 'clv') return [formatCompactCurrency(safeValue), 'Average CLV']
                if (key === 'probability') return [`${safeValue}%`, 'Engagement Probability']
                return [safeValue, safeName]
              }}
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
      <p className="mt-4 text-center italic">
        RFM-based customer segmentation showing distribution of customers and average CLV per
        segment
      </p>
    </div>
  )
})

CustomerSegmentChart.displayName = 'CustomerSegmentChart'

export default CustomerSegmentChart
