'use client'
import { memo } from 'react'

import { LazyLineChart as LineChart } from '@/components/charts/lazy-charts'
import { Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'
import { formatCompactCurrency } from '@/lib/data-formatters'
import { unitEconomicsTrendData } from '../data/constants'

const seriesColors = {
  ltv: chartCssVars.success,
  cac: chartCssVars.destructive,
  ratio: chartCssVars.primary,
}

const UnitEconomicsChart = memo(function UnitEconomicsChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={unitEconomicsTrendData}
            margin={{ top: 20, right: 30, left: 20, bottom: 20 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis
              dataKey="month"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
            />
            <YAxis
              yAxisId="currency"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => formatCompactCurrency(Number(value))}
            />
            <YAxis
              yAxisId="ratio"
              orientation="right"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${value}:1`}
            />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name) => {
                const safeValue = Number(value ?? 0)
                const safeName = String(name ?? '')
                if (safeName === 'ratio') return [`${safeValue.toFixed(1)}:1`, 'LTV:CAC Ratio']
                if (safeName === 'payback') return [`${safeValue.toFixed(1)} mo`, 'Payback Period']
                return [formatCompactCurrency(safeValue), safeName.toUpperCase()]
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
      <p className="mt-4 text-center italic">
        LTV:CAC ratio optimization achieving industry-benchmark 3.6:1+ efficiency through strategic
        partner channel management
      </p>
    </div>
  )
})

UnitEconomicsChart.displayName = 'UnitEconomicsChart'

export default UnitEconomicsChart
