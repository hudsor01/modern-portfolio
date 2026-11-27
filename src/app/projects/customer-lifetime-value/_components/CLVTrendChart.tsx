'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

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
import { clvTrendData } from '../data/constants'

const seriesColors = {
  actual: chartCssVars.success,
  predicted: chartCssVars.primary,
}

const CLVTrendChart = memo(function CLVTrendChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={clvTrendData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
          <XAxis
            dataKey="month"
            stroke={chartCssVars.axis}
            fontSize={12}
            tickLine={false}
            axisLine={{ stroke: chartCssVars.axisLine }}
            angle={-45}
            textAnchor="end"
            height={80}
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
              if (value === null) return ['N/A', safeName]
              if (safeName === 'actual') return [formatCompactCurrency(Number(value)), 'Actual CLV']
              if (safeName === 'predicted')
                return [formatCompactCurrency(Number(value)), 'Predicted CLV']
              if (safeName === 'Confidence Interval') {
                const low = item?.payload?.confidence_low
                const high = item?.payload?.confidence_high
                if (typeof low === 'number' && typeof high === 'number')
                  return [
                    `${formatCompactCurrency(low)} – ${formatCompactCurrency(high)}`,
                    'Confidence Interval',
                  ]
                return [formatCompactCurrency(Number(value)), 'Confidence Interval']
              }
              if (safeName === 'customers')
                return [Number(value).toLocaleString(), 'Customer Count']
              return [String(value), safeName]
            }}
          />
          <Legend {...legendProps} />

          {/* Confidence interval area */}
          <Area
            type="monotone"
            dataKey="confidence_high"
            stroke="none"
            fill={chartCssVars.chart1}
            fillOpacity={0.12}
            name="Confidence Interval"
            legendType="rect"
          />
          <Area
            type="monotone"
            dataKey="confidence_low"
            stroke="none"
            fill={chartCssVars.card}
            fillOpacity={1}
            name="Confidence lower bound mask"
            legendType="none"
            tooltipType="none"
          />

          {/* Actual CLV line */}
          <Line
            type="monotone"
            dataKey="actual"
            stroke={seriesColors.actual}
            strokeWidth={3}
            dot={{ fill: seriesColors.actual, strokeWidth: 2, r: 4 }}
            connectNulls={false}
            name="actual"
          />

          {/* Predicted CLV line */}
          <Line
            type="monotone"
            dataKey="predicted"
            stroke={seriesColors.predicted}
            strokeWidth={3}
            dot={{ fill: seriesColors.predicted, strokeWidth: 2, r: 4 }}
            strokeDasharray="5 5"
            name="predicted"
          />
        </ComposedChart>
      </ResponsiveContainer>
      <p className="mt-4 text-center italic">
        CLV trend analysis with 24-month forecasting and confidence intervals using BTYD predictive
        modeling
      </p>
    </div>
  )
})

CLVTrendChart.displayName = 'CLVTrendChart'

export default CLVTrendChart
