'use client'
import {
  type CSSProperties,
  memo,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { LazyRadarChart as RadarChart } from '@/components/charts/lazy-charts'
import {
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ResponsiveContainer,
  Legend,
  Tooltip,
  useMargin,
  usePlotArea,
  type LegendProps,
} from 'recharts'
import {
  FULL_CIRCLE_FROM_TOP,
  type PolarLayout,
  polarLabelRoom,
} from '@/components/charts/polar-label-room'
import {
  POLAR_TICK_FONT_PX,
  PolarRadiusTick,
  PolarWordTick,
  polarRingStep,
} from '@/components/charts/polar-ticks'
import { useTextMetrics } from '@/components/charts/text-metrics'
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

/**
 * Spoke labels: Recharts anchors each `tickSize` past the outer ring and PolarWordTick
 * stacks it one word per line. The room they need around the radar is derived at render
 * from the labels, their spoke order and the chart font (polarLabelRoom), with the radar
 * taking everything inside it (outerRadius 100%).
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

interface Margin {
  top: number
  right: number
  bottom: number
  left: number
}

/** What the chart has laid out: its plot-area centre and radius, under which margins. */
interface Layout {
  cx: number
  cy: number
  /** The radar's outer radius: outerRadius 100% of the plot area. */
  radius: number
  margin: Margin
}

const sameMargin = (a: Margin | undefined, b: Margin) =>
  a !== undefined &&
  a.top === b.top &&
  a.right === b.right &&
  a.bottom === b.bottom &&
  a.left === b.left

/**
 * Recharts centres a polar chart on the whole chart box, ignoring the margins and the
 * legend; this reports the centre of the plot area inside them (and the margins it was
 * laid out under) so the radar sits there.
 */
function PlotAreaCentre({ onChange }: { onChange: (layout: Layout) => void }) {
  const plot = usePlotArea()
  const margin = useMargin()
  const top = margin?.top ?? 0
  const right = margin?.right ?? 0
  const bottom = margin?.bottom ?? 0
  const left = margin?.left ?? 0
  const cx = plot ? plot.x + plot.width / 2 : undefined
  const cy = plot ? plot.y + plot.height / 2 : undefined
  const radius = plot ? Math.min(plot.width, plot.height) / 2 : undefined
  useLayoutEffect(() => {
    if (cx === undefined || cy === undefined || radius === undefined) return
    onChange({ cx, cy, radius, margin: { top, right, bottom, left } })
  }, [cx, cy, radius, top, right, bottom, left, onChange])
  return null
}

/** The element's width, read before the first paint and kept current on resize. */
function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/**
 * The legend's wrapper style: whatever the shared legend props set, then full width (the
 * fewest rows) and a top padding of `labelRoom`, the room for the 6 o'clock label between
 * the radar and the legend items. The label room is applied last so nothing replaces it.
 */
export function radarLegendStyle(
  shared: Pick<LegendProps, 'wrapperStyle' | 'labelStyle'>,
  labelRoom: number
): CSSProperties {
  return { ...shared.wrapperStyle, left: 0, width: '100%', paddingTop: labelRoom }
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
  const box = useRef<HTMLDivElement>(null)
  const metrics = useTextMetrics(box, POLAR_TICK_FONT_PX)
  const width = useElementWidth(box)
  const room = useMemo(
    () =>
      metrics && width > 0
        ? polarLabelRoom(LABELS, metrics, width, {
            tickSize: TICK_SIZE_PX,
            gap: EDGE_GAP_PX,
            layout: RADAR_LAYOUT,
          })
        : null,
    [metrics, width]
  )
  const margin = useMemo<Margin>(
    () => ({ top: room?.top ?? 0, right: room?.right ?? 0, bottom: 0, left: room?.left ?? 0 }),
    [room?.top, room?.right, room?.left]
  )
  const legendStyle = useMemo(
    () => radarLegendStyle(legendProps, room?.bottom ?? 0),
    [room?.bottom]
  )
  const [layout, setLayout] = useState<Layout>()
  const onLayout = useCallback(
    (next: Layout) =>
      setLayout((prev) =>
        prev?.cx === next.cx &&
        prev?.cy === next.cy &&
        prev?.radius === next.radius &&
        sameMargin(prev?.margin, next.margin)
          ? prev
          : next
      ),
    []
  )
  // Hidden until the radar is first centred under the derived margins; after that it
  // stays shown, so a resize never blinks it out.
  const [shown, setShown] = useState(false)
  const laidOut = room !== null && sameMargin(layout?.margin, margin)
  useLayoutEffect(() => {
    if (laidOut) setShown(true)
  }, [laidOut])
  const outer = (layout?.radius ?? 0) * RADAR_LAYOUT.outerRadius
  const ringStep = polarRingStep(outer * RADAR_LAYOUT.innerRadius, outer, RADIUS_TICK_COUNT)
  return (
    <div
      ref={box}
      className="h-full w-full"
      style={shown || laidOut ? undefined : { visibility: 'hidden' }}
    >
      {room && (
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart
            data={data}
            margin={margin}
            cx={layout?.cx}
            cy={layout?.cy}
            startAngle={RADAR_LAYOUT.startAngle}
            endAngle={RADAR_LAYOUT.endAngle}
            innerRadius={`${RADAR_LAYOUT.innerRadius * RADAR_LAYOUT.outerRadius * 100}%`}
            outerRadius={`${RADAR_LAYOUT.outerRadius * 100}%`}
          >
            <PlotAreaCentre onChange={onLayout} />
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
            <Legend {...legendProps} wrapperStyle={legendStyle} />
          </RadarChart>
        </ResponsiveContainer>
      )}
    </div>
  )
})

OperationalMetricsChart.displayName = 'OperationalMetricsChart'

export default OperationalMetricsChart
