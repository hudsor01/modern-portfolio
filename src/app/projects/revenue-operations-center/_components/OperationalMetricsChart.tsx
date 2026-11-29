'use client'
import { memo, useMemo, useRef } from 'react'

import { LazyRadarChart as RadarChart } from '@/components/charts/lazy-charts'
import {
  DefaultLegendContent,
  type LegendPayload,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  Tooltip,
} from 'recharts'
import {
  FULL_CIRCLE_FROM_TOP,
  type PolarLayout,
  polarLabelRoom,
  polarPlot,
} from '@/components/charts/polar-label-room'
import {
  POLAR_TICK_FONT_PX,
  PolarRadiusTick,
  PolarWordTick,
  polarRingStep,
} from '@/components/charts/polar-ticks'
import { useChartFrame } from '@/components/charts/text-metrics'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'

// Operational efficiency metrics across different areas. Row order is spoke order,
// clockwise from 12 o'clock: the two labels whose longest word is narrowest ('Quality',
// 'Accuracy') take the 3 and 9 o'clock spokes, where a label's width costs radar width.
// The margins are derived from this order (polarLabelRoom), so any order still fits.
const data = [
  {
    category: 'Sales Efficiency',
    current: 89.7,
    target: 85.0,
    industry: 78.3,
  },
  {
    category: 'Customer Success',
    current: 91.6,
    target: 88.0,
    industry: 79.8,
  },
  {
    category: 'Lead Quality',
    current: 94.3,
    target: 90.0,
    industry: 82.1,
  },
  {
    category: 'Forecast Reliability',
    current: 92.4,
    target: 88.0,
    industry: 74.6,
  },
  {
    category: 'Process Automation',
    current: 78.4,
    target: 80.0,
    industry: 68.9,
  },
  {
    category: 'Partner Enablement',
    current: 87.9,
    target: 85.0,
    industry: 71.2,
  },
  {
    category: 'Data Accuracy',
    current: 96.8,
    target: 95.0,
    industry: 85.7,
  },
  {
    category: 'Revenue Recognition',
    current: 98.2,
    target: 95.0,
    industry: 88.4,
  },
]

// One distinct paint per radar series (success/secondary/chart-2 are one colour).
const seriesColors = {
  current: chartCssVars.chart2,
  target: chartCssVars.chart1,
  industry: chartCssVars.chart4,
}

/** Series names: each Radar's `name` and its legend entry. */
const seriesNames = {
  current: 'Current Performance',
  target: 'Target',
  industry: 'Industry Avg',
} as const

/**
 * The legend Recharts would build for the three Radars (their name, a 'rect' icon in
 * their stroke), in its default 'value' order. It is drawn below the chart, outside the
 * plot area, so the radar's centre and radius depend only on the chart box and its
 * margins, all known on the first render.
 */
export const LEGEND_PAYLOAD: LegendPayload[] = (
  Object.keys(seriesNames) as Array<keyof typeof seriesNames>
)
  .map((key) => ({
    value: seriesNames[key],
    dataKey: key,
    type: 'rect' as const,
    color: seriesColors[key],
  }))
  // Code-point order, as Recharts' es-toolkit sortBy compares values.
  .sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))

/**
 * Spoke labels: Recharts anchors each `tickSize` past the outer ring and PolarWordTick
 * stacks it one word per line. The room they need around the radar is derived from the
 * labels, their spoke order and the chart font (polarLabelRoom); the radar takes the
 * plot area inside it (polarPlot).
 */
/** The radar's polar layout: RadarChart's angles and radii and the label room both read it. */
const RADAR_LAYOUT: PolarLayout = FULL_CIRCLE_FROM_TOP
const TICK_SIZE_PX = 8
const EDGE_GAP_PX = 4
const LABELS = data.map((row) => row.category)

/** Radius axis between the 12 and 1:30 spokes, so its labels never meet a spoke label. */
const RADIUS_AXIS_ANGLE = 67.5
/** Radius-axis ticks: 60, 70, 80, 90 and 100% over the [60, 100] domain. */
const RADIUS_TICK_COUNT = 5
/** Ring spacing under which only 60/80/100% are labelled (a 12px label is 15px tall). */
const RADIUS_LABEL_MIN_STEP_PX = 18

/** Radar tooltip value: every series is a percentage score. */
export function formatRadarValue(value: unknown): string {
  return `${Number(value ?? 0).toFixed(1)}%`
}

/** Radius-axis label: a whole-number percentage. */
export function formatRadiusTick(value: unknown): string {
  return `${String(value)}%`
}

const OperationalMetricsChart = memo(function OperationalMetricsChart() {
  const plotBox = useRef<HTMLDivElement>(null)
  const frame = useChartFrame(plotBox, POLAR_TICK_FONT_PX)
  const room = useMemo(
    () =>
      frame
        ? polarLabelRoom(LABELS, frame.metrics, frame.width, {
            tickSize: TICK_SIZE_PX,
            gap: EDGE_GAP_PX,
            layout: RADAR_LAYOUT,
          })
        : null,
    [frame]
  )
  const plot = frame && room ? polarPlot(frame.width, frame.height, room, RADAR_LAYOUT) : null
  return (
    <div className="flex h-full w-full flex-col">
      <div ref={plotBox} className="min-h-0 flex-1">
        {frame && room && plot && (
          <RadarChart
            width={frame.width}
            height={frame.height}
            data={data}
            margin={room}
            cx={plot.cx}
            cy={plot.cy}
            startAngle={RADAR_LAYOUT.startAngle}
            endAngle={RADAR_LAYOUT.endAngle}
            innerRadius={plot.innerRadius}
            outerRadius={plot.outerRadius}
          >
            <PolarGrid stroke={chartCssVars.grid} />
            <PolarAngleAxis
              dataKey="category"
              tickSize={TICK_SIZE_PX}
              tick={(props) => <PolarWordTick {...props} />}
            />
            <PolarRadiusAxis
              angle={RADIUS_AXIS_ANGLE}
              domain={[60, 100]}
              tickCount={RADIUS_TICK_COUNT}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tick={(props) => (
                <PolarRadiusTick
                  {...props}
                  format={formatRadiusTick}
                  count={RADIUS_TICK_COUNT}
                  stepPx={polarRingStep(plot.innerRadius, plot.outerRadius, RADIUS_TICK_COUNT)}
                  minStepPx={RADIUS_LABEL_MIN_STEP_PX}
                />
              )}
            />
            <Radar
              name={seriesNames.current}
              dataKey="current"
              stroke={seriesColors.current}
              fill={seriesColors.current}
              fillOpacity={0.3}
              strokeWidth={3}
            />
            <Radar
              name={seriesNames.target}
              dataKey="target"
              stroke={seriesColors.target}
              fill={seriesColors.target}
              fillOpacity={0.1}
              strokeWidth={2}
              strokeDasharray="5 5"
            />
            <Radar
              name={seriesNames.industry}
              dataKey="industry"
              stroke={seriesColors.industry}
              fill={seriesColors.industry}
              fillOpacity={0.1}
              strokeWidth={2}
              strokeDasharray="3 3"
            />
            <Tooltip {...tooltipProps} formatter={formatRadarValue} />
          </RadarChart>
        )}
      </div>
      <div className="recharts-legend-wrapper">
        <DefaultLegendContent {...legendProps} payload={LEGEND_PAYLOAD} />
      </div>
    </div>
  )
})

OperationalMetricsChart.displayName = 'OperationalMetricsChart'

export default OperationalMetricsChart
