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
import {
  axisStyles,
  chartConfig,
  chartCssVars,
  horizontalGridProps,
  legendProps,
  tooltipProps,
} from '@/lib/charts'
import { seriesTooltipFormatter } from '@/components/charts/series-tooltip'
import { clvTrendData } from '../data/constants'

type CLVTrendPoint = (typeof clvTrendData)[number]

// Range dataKey: Recharts draws an Area between the two values. Module-level so the
// tooltip formatter can identify the band by reference.
const confidenceRange = (d: CLVTrendPoint) => [d.confidence_low, d.confidence_high]

const seriesColors = {
  actual: chartCssVars.success,
  predicted: chartCssVars.primary,
}

const formatTooltip = seriesTooltipFormatter(
  {
    actual: [formatCompactCurrency, 'Actual CLV'],
    predicted: [formatCompactCurrency, 'Predicted CLV'],
    customers: [(value) => value.toLocaleString(), 'Customer Count'],
  },
  // A range Area's value is the [low, high] pair.
  {
    dataKey: confidenceRange,
    format: formatCompactCurrency,
    label: 'Confidence Interval',
    missing: 'N/A',
  }
)

const CLVTrendChart = memo(function CLVTrendChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={clvTrendData} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="month" {...axisStyles} angle={-45} textAnchor="end" height={80} />
          <YAxis {...axisStyles} tickFormatter={(value) => formatCompactCurrency(Number(value))} />
          <Tooltip {...tooltipProps} formatter={formatTooltip} />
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
  )
})

CLVTrendChart.displayName = 'CLVTrendChart'

export default CLVTrendChart
