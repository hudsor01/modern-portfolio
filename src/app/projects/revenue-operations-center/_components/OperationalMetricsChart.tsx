'use client'
import { memo, useCallback, useLayoutEffect, useState } from 'react'

import { LazyRadarChart as RadarChart } from '@/components/charts/lazy-charts'
import {
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ResponsiveContainer,
  Legend,
  Tooltip,
  usePlotArea,
} from 'recharts'
import { PolarRadiusTick, PolarWordTick, polarRingStep } from '@/components/charts/polar-ticks'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'

// Operational efficiency metrics across different areas. Row order is spoke order,
// clockwise from 12 o'clock: the two labels whose longest word is shortest ('Quality',
// 'Accuracy') take the 3 and 9 o'clock spokes, where a label's width costs radar width.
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

/**
 * Room around the radar for its spoke labels. Recharts anchors each label `tickSize` past
 * the outer ring, and PolarWordTick stacks it one word per line. Measured at 12px Spline
 * Sans (canvas measureText and the rendered boxes): the 9 o'clock label's longest word is
 * 'Accuracy' (50.9px), the 3 o'clock one's 'Quality' (39.2px), and a two-line label
 * reaches 27px above its anchor (stacked up) or 25.4px below it (stacked down).
 * outerRadius 100% gives the radar everything inside these margins.
 */
const TICK_SIZE_PX = 8
const EDGE_GAP_PX = 4
const LEFT_WORD_PX = 51
const RIGHT_WORD_PX = 40
const LABEL_REACH_PX = 28
const LABEL_ROOM_PX = TICK_SIZE_PX + LABEL_REACH_PX + EDGE_GAP_PX
const RADAR_MARGIN = {
  top: LABEL_ROOM_PX,
  right: TICK_SIZE_PX + RIGHT_WORD_PX + EDGE_GAP_PX,
  bottom: 0,
  left: TICK_SIZE_PX + LEFT_WORD_PX + EDGE_GAP_PX,
}
/**
 * The legend spans the chart's full width (fewest rows), and its top padding is the room
 * for the 6 o'clock label, which sits between the radar and the legend items.
 */
const RADAR_LEGEND_STYLE = { left: 0, width: '100%', paddingTop: LABEL_ROOM_PX }

/** Radius axis between the 12 and 1:30 spokes, so its labels never meet a spoke label. */
const RADIUS_AXIS_ANGLE = 67.5
/** Radius-axis ticks: 60, 70, 80, 90 and 100% over the [60, 100] domain. */
const RADIUS_TICK_COUNT = 5
/** Ring spacing under which only 60/80/100% are labelled (a 12px label is 15px tall). */
const RADIUS_LABEL_MIN_STEP_PX = 18

interface Centre {
  cx: number
  cy: number
  /** The radar's outer radius: outerRadius 100% of the plot area. */
  radius: number
}

/**
 * Recharts centres a polar chart on the whole chart box, ignoring the margins and the
 * legend; this reports the centre of the plot area inside them so the radar sits there.
 */
function PlotAreaCentre({ onChange }: { onChange: (centre: Centre) => void }) {
  const plot = usePlotArea()
  const cx = plot ? plot.x + plot.width / 2 : undefined
  const cy = plot ? plot.y + plot.height / 2 : undefined
  const radius = plot ? Math.min(plot.width, plot.height) / 2 : undefined
  useLayoutEffect(() => {
    if (cx !== undefined && cy !== undefined && radius !== undefined) onChange({ cx, cy, radius })
  }, [cx, cy, radius, onChange])
  return null
}

/** Radar tooltip value: every series is a percentage score. */
export function formatRadarValue(value: unknown): string {
  return `${Number(value ?? 0).toFixed(1)}%`
}

/** Radius-axis label: a whole-number percentage. */
export function formatRadiusTick(value: unknown): string {
  return `${String(value)}%`
}

const OperationalMetricsChart = memo(function OperationalMetricsChart() {
  const [centre, setCentre] = useState<Centre>()
  const onCentre = useCallback(
    (next: Centre) =>
      setCentre((prev) =>
        prev?.cx === next.cx && prev?.cy === next.cy && prev?.radius === next.radius ? prev : next
      ),
    []
  )
  const ringStep = polarRingStep(0, centre?.radius ?? 0, RADIUS_TICK_COUNT)
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart
          data={data}
          margin={RADAR_MARGIN}
          cx={centre?.cx}
          cy={centre?.cy}
          outerRadius="100%"
        >
          <PlotAreaCentre onChange={onCentre} />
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
                stepPx={ringStep}
                minStepPx={RADIUS_LABEL_MIN_STEP_PX}
              />
            )}
          />
          <Radar
            name="Current Performance"
            dataKey="current"
            stroke={seriesColors.current}
            fill={seriesColors.current}
            fillOpacity={0.3}
            strokeWidth={3}
          />
          <Radar
            name="Target"
            dataKey="target"
            stroke={seriesColors.target}
            fill={seriesColors.target}
            fillOpacity={0.1}
            strokeWidth={2}
            strokeDasharray="5 5"
          />
          <Radar
            name="Industry Avg"
            dataKey="industry"
            stroke={seriesColors.industry}
            fill={seriesColors.industry}
            fillOpacity={0.1}
            strokeWidth={2}
            strokeDasharray="3 3"
          />
          <Tooltip {...tooltipProps} formatter={formatRadarValue} />
          <Legend wrapperStyle={RADAR_LEGEND_STYLE} {...legendProps} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  )
})

OperationalMetricsChart.displayName = 'OperationalMetricsChart'

export default OperationalMetricsChart
