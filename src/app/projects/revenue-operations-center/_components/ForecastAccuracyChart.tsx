'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'
import { CHART_BOX } from '@/components/charts/chart-skeleton'
import { cn } from '@/lib/utils'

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

// Forecast accuracy data with confidence intervals
const data = [
  {
    month: 'Jan',
    forecast: 3200000,
    actual: 3530000,
    accuracy: 90.7,
    confidence_high: 3520000,
    confidence_low: 2880000,
  },
  {
    month: 'Feb',
    forecast: 3400000,
    actual: 3890000,
    accuracy: 87.4,
    confidence_high: 3740000,
    confidence_low: 3060000,
  },
  {
    month: 'Mar',
    forecast: 3600000,
    actual: 4260000,
    accuracy: 84.5,
    confidence_high: 3960000,
    confidence_low: 3240000,
  },
  {
    month: 'Apr',
    forecast: 3800000,
    actual: 4420000,
    accuracy: 86.0,
    confidence_high: 4180000,
    confidence_low: 3420000,
  },
  {
    month: 'May',
    forecast: 4000000,
    actual: 4900000,
    accuracy: 81.6,
    confidence_high: 4400000,
    confidence_low: 3600000,
  },
  {
    month: 'Jun',
    forecast: 4200000,
    actual: 5270000,
    accuracy: 79.7,
    confidence_high: 4620000,
    confidence_low: 3780000,
  },
  {
    month: 'Jul',
    forecast: 4400000,
    actual: 5550000,
    accuracy: 79.3,
    confidence_high: 4840000,
    confidence_low: 3960000,
  },
  {
    month: 'Aug',
    forecast: 4600000,
    actual: 5850000,
    accuracy: 78.6,
    confidence_high: 5060000,
    confidence_low: 4140000,
  },
  // Future predictions
  {
    month: 'Sep',
    forecast: 4800000,
    actual: null,
    accuracy: null,
    confidence_high: 5280000,
    confidence_low: 4320000,
  },
  {
    month: 'Oct',
    forecast: 5000000,
    actual: null,
    accuracy: null,
    confidence_high: 5500000,
    confidence_low: 4500000,
  },
  {
    month: 'Nov',
    forecast: 5200000,
    actual: null,
    accuracy: null,
    confidence_high: 5720000,
    confidence_low: 4680000,
  },
  {
    month: 'Dec',
    forecast: 5400000,
    actual: null,
    accuracy: null,
    confidence_high: 5940000,
    confidence_low: 4860000,
  },
]

// Range dataKey: Recharts draws an Area between the two values. Module-level so the
// tooltip formatter can identify the band by reference.
const confidenceRange = (d: (typeof data)[number]) => [d.confidence_low, d.confidence_high]

const seriesColors = {
  forecast: chartCssVars.primary,
  actual: chartCssVars.success,
  accuracy: chartCssVars.warning,
}

const ForecastAccuracyChart = memo(function ForecastAccuracyChart() {
  return (
    <div className={cn(CHART_BOX.md, 'flex flex-col')}>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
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
              yAxisId="revenue"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => formatCompactCurrency(Number(value))}
            />
            <YAxis
              yAxisId="accuracy"
              orientation="right"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${value}%`}
              domain={[70, 100]}
            />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name, item) => {
                const safeName = String(name ?? '')
                const key = String(item?.dataKey ?? '')
                if (key === 'forecast') return [formatCompactCurrency(Number(value)), 'Forecast']
                if (key === 'actual')
                  return [formatCompactCurrency(Number(value)), 'Actual Revenue']
                if (key === 'accuracy') return [`${Number(value)}%`, 'Accuracy']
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
                return [String(value), safeName]
              }}
            />
            <Legend {...legendProps} />

            {/* Confidence interval: one range Area from low to high, so nothing paints
              over the gridlines below the band */}
            <Area
              yAxisId="revenue"
              type="monotone"
              dataKey={confidenceRange}
              stroke="none"
              fill={chartCssVars.chart1}
              fillOpacity={0.12}
              name="Confidence Interval"
              legendType="rect"
            />

            {/* Forecast line */}
            <Line
              yAxisId="revenue"
              type="monotone"
              dataKey="forecast"
              stroke={seriesColors.forecast}
              strokeWidth={3}
              dot={{ fill: seriesColors.forecast, strokeWidth: 2, r: 4 }}
              name="Forecast"
            />

            {/* Actual revenue line */}
            <Line
              yAxisId="revenue"
              type="monotone"
              dataKey="actual"
              stroke={seriesColors.actual}
              strokeWidth={3}
              dot={{ fill: seriesColors.actual, strokeWidth: 2, r: 4 }}
              connectNulls={false}
              name="Actual Revenue"
            />

            {/* Accuracy line */}
            <Line
              yAxisId="accuracy"
              type="monotone"
              dataKey="accuracy"
              stroke={seriesColors.accuracy}
              strokeWidth={3}
              dot={{ fill: seriesColors.accuracy, strokeWidth: 2, r: 4 }}
              connectNulls={false}
              strokeDasharray="5 5"
              name="Accuracy"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        Revenue forecasting accuracy analysis showing 96.8% average accuracy with predictive
        confidence intervals
      </p>
    </div>
  )
})

ForecastAccuracyChart.displayName = 'ForecastAccuracyChart'

export default ForecastAccuracyChart
