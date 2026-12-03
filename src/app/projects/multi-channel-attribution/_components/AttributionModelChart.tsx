'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyBarChart as BarChart } from '@/components/charts/lazy-charts'
import { Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import {
  axisStyles,
  chartConfig,
  chartCssVars,
  horizontalGridProps,
  tooltipProps,
} from '@/lib/charts'
import { seriesTooltipFormatter } from '@/components/charts/series-tooltip'
import { attributionModels } from '../data/constants'

const seriesColors = {
  accuracy: chartCssVars.warning,
  conversions: chartCssVars.primary,
  roi: chartCssVars.success,
}

const formatTooltip = seriesTooltipFormatter({
  accuracy: [(value) => `${value}%`, 'Attribution Accuracy'],
  conversions: [(value) => value.toLocaleString(), 'Attributed Conversions'],
  roi: [formatCompactCurrency, 'Attributed ROI'],
})

const AttributionModelChart = memo(function AttributionModelChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={attributionModels} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="model" {...axisStyles} angle={-45} textAnchor="end" height={100} />
          <YAxis
            yAxisId="accuracy"
            {...axisStyles}
            tickFormatter={(value) => `${value}%`}
            domain={[60, 100]}
          />
          <YAxis
            yAxisId="roi"
            orientation="right"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <Tooltip
            {...tooltipProps}
            formatter={formatTooltip}
            labelFormatter={(label) => `Model: ${label}`}
          />
          <Bar
            yAxisId="accuracy"
            dataKey="accuracy"
            fill={seriesColors.accuracy}
            radius={[4, 4, 0, 0]}
            name="accuracy"
          />
          <Bar
            yAxisId="roi"
            dataKey="roi"
            fill={seriesColors.roi}
            radius={[4, 4, 0, 0]}
            name="roi"
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
})

AttributionModelChart.displayName = 'AttributionModelChart'

export default AttributionModelChart
