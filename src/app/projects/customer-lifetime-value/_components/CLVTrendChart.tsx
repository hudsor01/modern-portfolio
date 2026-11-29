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

type CLVTrendPoint = (typeof clvTrendData)[number]

// Range dataKey: Recharts draws an Area between the two values. Module-level so the
// tooltip formatter can identify the band by reference.
const confidenceRange = (d: CLVTrendPoint) => [d.confidence_low, d.confidence_high]

const seriesColors = {
  actual: chartCssVars.success,
  predicted: chartCssVars.primary,
}

const CLVTrendChart = memo(function CLVTrendChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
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
                const key = String(item?.dataKey ?? '')
                if (key === 'actual') return [formatCompactCurrency(Number(value)), 'Actual CLV']
                if (key === 'predicted')
                  return [formatCompactCurrency(Number(value)), 'Predicted CLV']
                if (item?.dataKey === confidenceRange) {
                  // A range Area's value is the [low, high] pair.
                  const [low, high] = Array.isArray(value) ? value : []
                  return typeof low === 'number' && typeof high === 'number'
                    ? [
                        `${formatCompactCurrency(low)} – ${formatCompactCurrency(high)}`,
                        'Confidence Interval',
                      ]
                    : ['N/A', 'Confidence Interval']
                }
                if (key === 'customers') return [Number(value).toLocaleString(), 'Customer Count']
                return [String(value), safeName]
              }}
            />
            <Legend {...legendProps} />

            {/* Confidence interval: one range Area from low to high, so nothing paints
              over the gridlines below the band */}
            <Area
              type="monotone"
              dataKey={confidenceRange}
              stroke="none"
              fill={chartCssVars.chart1}
              fillOpacity={0.12}
              name="Confidence Interval"
              legendType="rect"
            />

            {/* Actual CLV line */}
            <Line
              type="monotone"
              dataKey="actual"
              stroke={seriesColors.actual}
              strokeWidth={3}
              dot={{ fill: seriesColors.actual, strokeWidth: 2, r: 4 }}
              connectNulls={false}
              name="Actual CLV"
            />

            {/* Predicted CLV line */}
            <Line
              type="monotone"
              dataKey="predicted"
              stroke={seriesColors.predicted}
              strokeWidth={3}
              dot={{ fill: seriesColors.predicted, strokeWidth: 2, r: 4 }}
              strokeDasharray="5 5"
              name="Predicted CLV"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        CLV trend analysis with 24-month forecasting and confidence intervals using BTYD predictive
        modeling
      </p>
    </div>
  )
})

CLVTrendChart.displayName = 'CLVTrendChart'

export default CLVTrendChart
