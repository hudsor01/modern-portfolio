// @vitest-environment jsdom
import type { ReactElement, ReactNode } from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { FULL_CIRCLE_FROM_TOP, polarLabelRoom } from '@/components/charts/polar-label-room'
import { PolarRadiusTick, PolarWordTick, polarRingStep } from '@/components/charts/polar-ticks'
import type { TextMetrics } from '@/components/charts/text-metrics'

type Props = Record<string, unknown>

const captured = vi.hoisted(() => ({
  chart: [] as Props[],
  angle: [] as Props[],
  radius: [] as Props[],
  legend: [] as Props[],
  plot: undefined as { x: number; y: number; width: number; height: number } | undefined,
}))

/** 12px Spline Sans, measured with canvas measureText in Chromium (widths in px). */
const SPLINE = vi.hoisted<Record<string, number>>(() => ({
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
}))
const spline: TextMetrics = { width: (w) => SPLINE[w] ?? Number.NaN, ascent: 12, descent: 3 }

vi.mock('@/components/charts/text-metrics', () => ({
  useTextMetrics: () => ({ width: (w: string) => SPLINE[w] ?? Number.NaN, ascent: 12, descent: 3 }),
}))

vi.mock('@/components/charts/lazy-charts', () => ({
  LazyRadarChart: ({ children, ...props }: { children: ReactNode }) => {
    captured.chart.push(props)
    return <div>{children}</div>
  },
}))

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PolarGrid: () => null,
  PolarAngleAxis: (props: Props) => {
    captured.angle.push(props)
    return null
  },
  PolarRadiusAxis: (props: Props) => {
    captured.radius.push(props)
    return null
  },
  Radar: () => null,
  Legend: (props: Props) => {
    captured.legend.push(props)
    return null
  },
  Tooltip: () => null,
  usePlotArea: () => captured.plot,
  // The margins the chart was last given, as Recharts' store would hold them.
  useMargin: () => captured.chart.at(-1)?.margin,
}))

/** The chart box is 220px wide: the radar card at a 320px viewport. */
const CHART_WIDTH = 220
const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
beforeAll(() => {
  rect.mockReturnValue({ width: CHART_WIDTH, height: 350 } as DOMRect)
})
afterAll(() => {
  rect.mockRestore()
})

import OperationalMetricsChart, { radarLegendStyle } from '../OperationalMetricsChart'
import { legendProps } from '@/lib/charts'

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
    captured.chart.length = 0
    captured.angle.length = 0
    captured.radius.length = 0
    captured.legend.length = 0
    captured.plot = undefined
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
      CHART_WIDTH,
      { tickSize: 8, gap: 4, layout: FULL_CIRCLE_FROM_TOP }
    )
    expect(chart.margin).toEqual({ top: room.top, right: room.right, bottom: 0, left: room.left })
    // 'Accuracy' (50.9px) on the left, 'Quality' (39.23px) on the right, 8px tick, 4px gap.
    expect(chart.margin).toMatchObject({ left: 63, right: 52 })
    // The legend's top padding is the room for the 6 o'clock label.
    const legendStyle = (captured.legend.at(-1)?.wrapperStyle ?? {}) as Props
    expect(legendStyle.paddingTop).toBe(room.bottom)
  })

  it('a margin left over from another order would not fit (seeded: swapped sides)', () => {
    const { data } = renderChart()
    const swapped = data.map((r) => r.category)
    ;[swapped[2], swapped[6]] = [swapped[6] as string, swapped[2] as string]
    const room = polarLabelRoom(swapped, spline, CHART_WIDTH, {
      tickSize: 8,
      gap: 4,
      layout: FULL_CIRCLE_FROM_TOP,
    })
    // With Data Accuracy on the right the room moves with it; the chart's own right
    // margin (52px) is too small for 'Accuracy' there.
    expect(room.right).toBeGreaterThan(52)
  })

  it('gives the legend the shared legend props and a label room nothing can replace', () => {
    renderChart()
    const legend = captured.legend.at(-1) ?? {}
    expect(legend.labelStyle).toBe(legendProps.labelStyle)
    const style = (legend.wrapperStyle ?? {}) as Props
    expect(style).toMatchObject({ left: 0, width: '100%' })
    expect(style.paddingTop).toBeGreaterThan(0)
  })

  it('merges a shared wrapperStyle under the label room, never over it', () => {
    const shared = { wrapperStyle: { paddingTop: 0, marginTop: 2, width: 10 } }
    expect(radarLegendStyle(shared, 38)).toEqual({
      paddingTop: 38,
      marginTop: 2,
      left: 0,
      width: '100%',
    })
    // Seeded: the old order, wrapperStyle before the spread, let the spread replace it.
    const before = Object.assign({ wrapperStyle: radarLegendStyle({}, 38) }, shared)
    expect(before.wrapperStyle.paddingTop).toBe(0)
  })

  it('centres the radar on the plot area Recharts reports, and then shows it', () => {
    captured.plot = { x: 63, y: 39, width: 105, height: 200 }
    const { container } = render(<OperationalMetricsChart />)
    const chart = captured.chart.at(-1) ?? {}
    expect(chart.cx).toBe(63 + 105 / 2)
    expect(chart.cy).toBe(39 + 200 / 2)
    expect((container.firstElementChild as HTMLElement).style.visibility).toBe('')
    // The ring step comes from the same plot area: radius 52.5px over 4 gaps.
    const tick = captured.radius.at(-1)?.tick as (p: Props) => ReactElement<Props>
    const element = tick({ x: 0, y: 0, index: 1, payload: { value: 70, coordinate: 13 } })
    expect(element.props.stepPx).toBe(polarRingStep(0, 52.5, 5))
  })

  it('stays hidden until Recharts has laid the radar out under those margins', () => {
    const { container } = render(<OperationalMetricsChart />)
    const box = container.firstElementChild as HTMLElement
    // No plot area reported yet: the margins are not confirmed.
    expect(box.style.visibility).toBe('hidden')
  })

  it('renders every spoke label with PolarWordTick and gives the radar the leftover room', () => {
    const { chart, angle } = renderChart()
    expect(chart.outerRadius).toBe('100%')
    // The angles come from the same layout the label room was derived from.
    expect(chart.startAngle).toBe(FULL_CIRCLE_FROM_TOP.startAngle)
    expect(chart.endAngle).toBe(FULL_CIRCLE_FROM_TOP.endAngle)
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
