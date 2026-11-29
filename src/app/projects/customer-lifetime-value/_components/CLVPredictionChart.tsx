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
  DefaultTooltipContent,
  type TooltipPayloadEntry,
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

type PredictionDatum = (typeof clvPredictionData)[number]

// A scatter point's tooltip payload holds the x/y axis values under their raw dataKeys,
// so the rows are built from the point: segment as the label, then each figure.
function predictionTooltipRows(point: PredictionDatum): TooltipPayloadEntry[] {
  const row = (name: string, value: string, dataKey: string): TooltipPayloadEntry => ({
    name,
    value,
    dataKey,
    graphicalItemId: dataKey,
  })
  return [
    row('Predicted CLV', formatCompactCurrency(point.predicted), 'predicted'),
    row('Actual CLV', formatCompactCurrency(point.actual), 'actual'),
    row('Accuracy', `${point.accuracy}%`, 'accuracy'),
  ]
}

export function PredictionTooltipContent({
  active,
  payload,
}: {
  active?: boolean
  payload?: ReadonlyArray<{ payload?: PredictionDatum }>
}) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return (
    <DefaultTooltipContent
      {...tooltipProps}
      label={`Segment: ${point.segment}`}
      payload={predictionTooltipRows(point)}
    />
  )
}

const CLVPredictionChart = memo(function CLVPredictionChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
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
            <Tooltip {...tooltipProps} content={PredictionTooltipContent} />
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
      </div>
      <p className="mt-4 text-center italic">
        Scatter plot showing BTYD model predictions vs actual CLV performance with 94.3% average
        accuracy
      </p>
    </div>
  )
})

CLVPredictionChart.displayName = 'CLVPredictionChart'

export default CLVPredictionChart
