'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyBarChart as BarChart } from '@/components/charts/lazy-charts'
import { Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { chartCssVars, tooltipProps } from '@/lib/charts'

// Attribution model comparison data
const data = [
  { model: 'First-Touch', accuracy: 68.2, conversions: 1456, roi: 340000 },
  { model: 'Last-Touch', accuracy: 72.4, conversions: 1823, roi: 420000 },
  { model: 'Linear', accuracy: 78.9, conversions: 2104, roi: 580000 },
  { model: 'Time-Decay', accuracy: 84.6, conversions: 2456, roi: 720000 },
  { model: 'Position-Based', accuracy: 87.3, conversions: 2698, roi: 840000 },
  { model: 'Data-Driven (ML)', accuracy: 92.4, conversions: 2847, roi: 1200000 },
]

const seriesColors = {
  accuracy: chartCssVars.warning,
  conversions: chartCssVars.primary,
  roi: chartCssVars.success,
}

const AttributionModelChart = memo(function AttributionModelChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis
              dataKey="model"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              angle={-45}
              textAnchor="end"
              height={100}
            />
            <YAxis
              yAxisId="accuracy"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${value}%`}
              domain={[60, 100]}
            />
            <YAxis
              yAxisId="roi"
              orientation="right"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => formatCompactCurrency(Number(value))}
            />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name) => {
                const safeValue = Number(value ?? 0)
                const safeName = String(name ?? '')
                if (safeName === 'accuracy') return [`${safeValue}%`, 'Attribution Accuracy']
                if (safeName === 'conversions')
                  return [safeValue.toLocaleString(), 'Attributed Conversions']
                if (safeName === 'roi') return [formatCompactCurrency(safeValue), 'Attributed ROI']
                return [safeValue, safeName]
              }}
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
      <p className="mt-4 text-center italic">
        Attribution model performance comparison showing ML-driven model achieving 92.4% accuracy vs
        traditional approaches
      </p>
    </div>
  )
})

AttributionModelChart.displayName = 'AttributionModelChart'

export default AttributionModelChart
