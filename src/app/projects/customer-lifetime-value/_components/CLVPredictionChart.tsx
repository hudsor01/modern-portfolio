'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyScatterChart as ScatterChart } from '@/components/charts/lazy-charts'
import {
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { chartCssVars, segmentColors, tooltipProps } from '@/lib/charts'
import { clvPredictionData } from '../data/constants'

const scatterSegmentColors = {
  Champions: segmentColors.Champions,
  Loyal: segmentColors.Loyal,
  Potential: segmentColors.Potential,
  'At Risk': segmentColors['At Risk'],
  "Can't Lose": segmentColors["Can't Lose"],
}

const CLVPredictionChart = memo(function CLVPredictionChart() {
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart
          data={clvPredictionData}
          margin={{ top: 20, right: 30, left: 20, bottom: 20 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} />
          <XAxis
            type="number"
            dataKey="predicted"
            stroke={chartCssVars.axis}
            fontSize={12}
            tickLine={false}
            axisLine={{ stroke: chartCssVars.axisLine }}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
            domain={['dataMin - 100', 'dataMax + 100']}
          />
          <YAxis
            type="number"
            dataKey="actual"
            stroke={chartCssVars.axis}
            fontSize={12}
            tickLine={false}
            axisLine={{ stroke: chartCssVars.axisLine }}
            tickFormatter={(value) => formatCompactCurrency(Number(value))}
            domain={['dataMin - 100', 'dataMax + 100']}
          />
          {/* Perfect prediction reference line */}
          <ReferenceLine
            stroke={chartCssVars.axisLine}
            strokeDasharray="5 5"
            segment={[
              { x: 1000, y: 1000 },
              { x: 3500, y: 3500 },
            ]}
          />
          <Tooltip
            {...tooltipProps}
            formatter={(value, name) => {
              const safeValue = Number(value ?? 0)
              const safeName = String(name ?? '')
              if (safeName === 'actual') return [formatCompactCurrency(safeValue), 'Actual CLV']
              return [safeValue, safeName]
            }}
            labelFormatter={(label, payload) => {
              if (payload?.[0]) {
                const point = payload[0].payload
                return [
                  `Segment: ${point.segment}`,
                  `Predicted: ${formatCompactCurrency(point.predicted)}`,
                  `Accuracy: ${point.accuracy}%`,
                ]
              }
              return label
            }}
          />
          {Object.entries(scatterSegmentColors).map(([segment, color]) => (
            <Scatter
              key={segment}
              name={segment}
              data={clvPredictionData.filter((d) => d.segment === segment)}
              fill={color}
              r={6}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
      <p className="mt-4 text-center italic">
        Scatter plot showing BTYD model predictions vs actual CLV performance with 94.3% average
        accuracy
      </p>
    </div>
  )
})

CLVPredictionChart.displayName = 'CLVPredictionChart'

export default CLVPredictionChart
