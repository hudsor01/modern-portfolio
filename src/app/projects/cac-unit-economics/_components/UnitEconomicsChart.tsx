'use client'
import { memo } from 'react'

import { LazyLineChart as LineChart } from '@/components/charts/lazy-charts'
import { Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import {
  axisStyles,
  chartConfig,
  chartCssVars,
  horizontalGridProps,
  legendProps,
  tooltipProps,
} from '@/lib/charts'
import { formatCompactCurrency } from '@/lib/data-formatters'
import { unitEconomicsTrendData } from '../data/constants'

const seriesColors = {
  ltv: chartCssVars.success,
  cac: chartCssVars.destructive,
  ratio: chartCssVars.primary,
}

const UnitEconomicsChart = memo(function UnitEconomicsChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={unitEconomicsTrendData} margin={chartConfig.margins.medium}>
          <CartesianGrid {...horizontalGridProps} />
          <XAxis dataKey="month" {...axisStyles} />
          <YAxis
            yAxisId="currency"
            {...axisStyles}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
          />
          <YAxis
            yAxisId="ratio"
            orientation="right"
            {...axisStyles}
            tickFormatter={(value) => `${value}:1`}
          />
          <Tooltip
            {...tooltipProps}
            formatter={(value, name, item) => {
              const safeValue = Number(value ?? 0)
              const safeName = String(name ?? '')
              // Match the series by dataKey: the display name ("LTV:CAC Ratio") is not the key.
              if (item?.dataKey === 'ratio') return [`${safeValue.toFixed(1)}:1`, safeName]
              return [formatCompactCurrency(safeValue), safeName]
            }}
          />
          <Legend {...legendProps} />
          <Line
            yAxisId="currency"
            type="monotone"
            dataKey="ltv"
            stroke={seriesColors.ltv}
            strokeWidth={3}
            dot={{ fill: seriesColors.ltv, strokeWidth: 2, r: 4 }}
            name="LTV"
          />
          <Line
            yAxisId="currency"
            type="monotone"
            dataKey="cac"
            stroke={seriesColors.cac}
            strokeWidth={3}
            dot={{ fill: seriesColors.cac, strokeWidth: 2, r: 4 }}
            name="CAC"
          />
          <Line
            yAxisId="ratio"
            type="monotone"
            dataKey="ratio"
            stroke={seriesColors.ratio}
            strokeWidth={3}
            dot={{ fill: seriesColors.ratio, strokeWidth: 2, r: 4 }}
            name="LTV:CAC Ratio"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
})

UnitEconomicsChart.displayName = 'UnitEconomicsChart'

export default UnitEconomicsChart
