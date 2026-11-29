// @vitest-environment jsdom
import type { ReactElement, ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import {
  FULL_CIRCLE_FROM_TOP,
  polarLabelRoom,
  polarPlot,
} from '@/components/charts/polar-label-room'
import { PolarRadiusTick, PolarWordTick, polarRingStep } from '@/components/charts/polar-ticks'
import type { ChartFrame, TextMetrics } from '@/components/charts/text-metrics'
import { legendProps } from '@/lib/charts'

type Props = Record<string, unknown>

/** 12px Spline Sans, measured with canvas measureText in Chromium (widths in px). */
const SPLINE: Record<string, number> = {
  Sales: 29.43,
  Efficiency: 54.49,
  Lead: 26.27,
  Quality: 39.23,
  Process: 43.54,
  Automation: 64.42,
  Data: 25.67,
  Accuracy: 50.9,
  Forecast: 47.83,
  Reliability: 53.69,
  Partner: 40.93,
  Enablement: 65.8,
  Customer: 54.2,
  Success: 45.4,
  Revenue: 47.06,
  Recognition: 65.69,
}
const spline: TextMetrics = { width: (w) => SPLINE[w] ?? Number.NaN, ascent: 12, descent: 3 }

/** The radar's plot box at a 320px viewport: 220px wide, the chart box less its legend. */
const FRAME: ChartFrame = { width: 220, height: 287, metrics: spline }

const captured = vi.hoisted(() => ({
  frame: null as unknown,
  chart: [] as Props[],
  angle: [] as Props[],
  radius: [] as Props[],
  radars: [] as Props[],
  legend: [] as Props[],
}))

vi.mock('@/components/charts/text-metrics', () => ({
  useChartFrame: () => captured.frame,
}))

vi.mock('@/components/charts/lazy-charts', () => ({
  LazyRadarChart: ({ children, ...props }: { children: ReactNode }) => {
    captured.chart.push(props)
    return <div data-testid="radar-chart">{children}</div>
  },
}))

vi.mock('recharts', () => ({
  PolarGrid: () => null,
  PolarAngleAxis: (props: Props) => {
    captured.angle.push(props)
    return null
  },
  PolarRadiusAxis: (props: Props) => {
    captured.radius.push(props)
    return null
  },
  Radar: (props: Props) => {
    captured.radars.push(props)
    return null
  },
  DefaultLegendContent: (props: Props) => {
    captured.legend.push(props)
    return null
  },
  Tooltip: () => null,
}))

import OperationalMetricsChart, { LEGEND_PAYLOAD } from '../OperationalMetricsChart'

const ROOM_OPTS = { tickSize: 8, gap: 4, layout: FULL_CIRCLE_FROM_TOP }

/** Every row as it shipped before the spoke reorder: values must not move with it. */
const ROWS: Record<string, [number, number, number]> = {
  'Sales Efficiency': [89.7, 85.0, 78.3],
  'Lead Quality': [94.3, 90.0, 82.1],
  'Process Automation': [78.4, 80.0, 68.9],
  'Data Accuracy': [96.8, 95.0, 85.7],
  'Forecast Reliability': [92.4, 88.0, 74.6],
  'Partner Enablement': [87.9, 85.0, 71.2],
  'Customer Success': [91.6, 88.0, 79.8],
  'Revenue Recognition': [98.2, 95.0, 88.4],
}

type Row = { category: string; current: number; target: number; industry: number }

/** Spoke angles of an 8-spoke radar (Recharts starts at 90° and steps 45°). */
const onSpoke = (angle: number) => ((angle % 45) + 45) % 45 === 0

const LEGEND_LABELS = (chart: Props) => (chart.data as Row[]).map((r) => r.category)

function renderChart() {
  render(<OperationalMetricsChart />)
  const chart = captured.chart.at(-1)
  const angle = captured.angle.at(-1)
  const radius = captured.radius.at(-1)
  if (!chart || !angle || !radius) throw new Error('radar did not render its chart and axes')
  return { chart, angle, radius, data: chart.data as Row[] }
}

describe('OperationalMetricsChart axes', () => {
  beforeEach(() => {
    captured.frame = FRAME
    captured.chart.length = 0
    captured.angle.length = 0
    captured.radius.length = 0
    captured.radars.length = 0
    captured.legend.length = 0
  })

  it('keeps all eight categories, character for character, with their values', () => {
    const { data } = renderChart()
    expect(data).toHaveLength(8)
    expect(data.map((r) => r.category).sort()).toEqual(Object.keys(ROWS).sort())
    for (const row of data) {
      expect([row.current, row.target, row.industry], row.category).toEqual(ROWS[row.category])
    }
  })

  it('puts Lead Quality on the 3 o’clock spoke and Data Accuracy on the 9 o’clock one', () => {
    const { data } = renderChart()
    // Row i is spoke i, clockwise from 12 o'clock: 2 is 3 o'clock, 6 is 9 o'clock.
    expect(data[2]?.category).toBe('Lead Quality')
    expect(data[6]?.category).toBe('Data Accuracy')
  })

  it('derives the margins from its own rows, spoke by spoke', () => {
    const { chart, data } = renderChart()
    const room = polarLabelRoom(
      data.map((r) => r.category),
      spline,
      FRAME.width,
      ROOM_OPTS
    )
    expect(chart.margin).toEqual(room)
    // 'Accuracy' (50.9px) on the left, 'Quality' (39.23px) on the right, 8px tick, 4px gap.
    expect(chart.margin).toMatchObject({ left: 63, right: 52 })
  })

  it('a margin left over from another order would not fit (seeded: swapped sides)', () => {
    const { data } = renderChart()
    const swapped = data.map((r) => r.category)
    ;[swapped[2], swapped[6]] = [swapped[6] as string, swapped[2] as string]
    const room = polarLabelRoom(swapped, spline, FRAME.width, ROOM_OPTS)
    // With Data Accuracy on the right the room moves with it; the chart's own right
    // margin (52px) is too small for 'Accuracy' there.
    expect(room.right).toBeGreaterThan(52)
  })

  it('lays the radar out in its first render: size, centre and radii from the frame', () => {
    const { chart } = renderChart()
    // One chart render: nothing waits for Recharts to report a plot area back.
    expect(captured.chart).toHaveLength(1)
    const room = polarLabelRoom(LEGEND_LABELS(chart), spline, FRAME.width, ROOM_OPTS)
    const plot = polarPlot(FRAME.width, FRAME.height, room, FULL_CIRCLE_FROM_TOP)
    expect(plot).not.toBeNull()
    expect(chart).toMatchObject({
      width: FRAME.width,
      height: FRAME.height,
      cx: plot?.cx,
      cy: plot?.cy,
      innerRadius: plot?.innerRadius,
      outerRadius: plot?.outerRadius,
      startAngle: FULL_CIRCLE_FROM_TOP.startAngle,
      endAngle: FULL_CIRCLE_FROM_TOP.endAngle,
    })
    // The plot area's centre, not the chart box's (Recharts' default).
    expect(chart.cx).not.toBe(FRAME.width / 2)
    // The ring step comes from the same radii.
    const tick = captured.radius.at(-1)?.tick as (p: Props) => ReactElement<Props>
    const element = tick({ x: 0, y: 0, index: 1, payload: { value: 70, coordinate: 13 } })
    expect(element.props.stepPx).toBe(
      polarRingStep(plot?.innerRadius ?? 0, plot?.outerRadius ?? 0, 5)
    )
  })

  it('draws no chart until the frame is read, nor when the margins leave no plot area', () => {
    captured.frame = null
    const first = render(<OperationalMetricsChart />)
    expect(first.queryByTestId('radar-chart')).toBeNull()
    first.unmount()
    // 115px leaves the 63 + 52px of side room no plot width at all.
    captured.frame = { ...FRAME, width: 115 }
    const narrow = render(<OperationalMetricsChart />)
    expect(narrow.queryByTestId('radar-chart')).toBeNull()
    // The legend is laid out from the start, so the plot box never changes under it.
    expect(captured.legend.length).toBeGreaterThan(0)
  })

  it('draws the legend Recharts would build for its Radars, with the shared legend props', async () => {
    renderChart()
    const legend = captured.legend.at(-1) ?? {}
    expect(legend.labelStyle).toBe(legendProps.labelStyle)
    expect(legend.payload).toBe(LEGEND_PAYLOAD)
    // Recharts' Radar defaults, read from the installed module (not a hard-coded 'rect').
    const { defaultRadarProps } = await vi.importActual<{
      defaultRadarProps: { legendType: string }
    }>('recharts/es6/polar/Radar')
    expect(typeof defaultRadarProps.legendType).toBe('string')
    // One entry per Radar, as Recharts builds it: its name, its legendType (Recharts'
    // default when unset) and its stroke, in code-point order of value (Recharts' default
    // itemSorter 'value' through es-toolkit sortBy).
    const fromRadars = captured.radars
      .map((r) => ({
        value: r.name,
        dataKey: r.dataKey,
        type: r.legendType ?? defaultRadarProps.legendType,
        color: r.stroke,
      }))
      .sort((a, b) => {
        const [x, y] = [String(a.value), String(b.value)]
        return x < y ? -1 : x > y ? 1 : 0
      })
    expect(LEGEND_PAYLOAD).toEqual(fromRadars)
    expect(LEGEND_PAYLOAD.map((p) => p.value)).toEqual([
      'Current Performance',
      'Industry Avg',
      'Target',
    ])
  })

  it('renders every spoke label with PolarWordTick', () => {
    const { angle } = renderChart()
    const tick = angle.tick as (p: Props) => ReactElement
    expect(typeof tick).toBe('function')
    expect(tick({ x: 0, y: 0, payload: { value: 'Lead Quality', coordinate: 0 } }).type).toBe(
      PolarWordTick
    )
  })

  it('runs the radius axis between two spokes with upright PolarRadiusTick labels', () => {
    const { radius } = renderChart()
    expect(onSpoke(radius.angle as number)).toBe(false)
    const tick = radius.tick as (p: Props) => ReactElement<Props>
    const element = tick({ x: 0, y: 0, index: 4, payload: { value: 100, coordinate: 100 } })
    expect(element.type).toBe(PolarRadiusTick)
    expect((element.props.format as (v: unknown) => string)(100)).toBe('100%')
    // The drop rule counts the axis' own ticks.
    expect(radius.tickCount).toBe(5)
    expect(element.props.count).toBe(radius.tickCount)
  })

  it('the spoke check catches a radius axis on a spoke (seeded: the old 90°)', () => {
    expect(onSpoke(90)).toBe(true)
    expect(onSpoke(0)).toBe(true)
    expect(onSpoke(-135)).toBe(true)
    expect(onSpoke(67.5)).toBe(false)
  })
})
