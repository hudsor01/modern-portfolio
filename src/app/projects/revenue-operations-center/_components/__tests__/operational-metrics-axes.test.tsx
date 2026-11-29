// @vitest-environment jsdom
import type { ReactElement, ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { PolarRadiusTick, PolarWordTick } from '@/components/charts/polar-ticks'

type Props = Record<string, unknown>

const captured = vi.hoisted(() => ({
  chart: [] as Props[],
  angle: [] as Props[],
  radius: [] as Props[],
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
  Legend: () => null,
  Tooltip: () => null,
  usePlotArea: () => undefined,
}))

import OperationalMetricsChart from '../OperationalMetricsChart'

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
  })

  it('keeps all eight categories, character for character, with their values', () => {
    const { data } = renderChart()
    expect(data).toHaveLength(8)
    expect(data.map((r) => r.category).sort()).toEqual(Object.keys(ROWS).sort())
    for (const row of data) {
      expect([row.current, row.target, row.industry], row.category).toEqual(ROWS[row.category])
    }
  })

  it('puts the two labels with the shortest longest word on the 3 and 9 o’clock spokes', () => {
    const { data } = renderChart()
    const longestWord = (label: string) => Math.max(...label.split(' ').map((w) => w.length))
    const sides = [data[2], data[6]].map((r) => r?.category ?? '')
    const rest = data.filter((_, i) => i !== 2 && i !== 6).map((r) => r.category)
    expect(sides.sort()).toEqual(['Data Accuracy', 'Lead Quality'])
    for (const side of sides) {
      for (const other of rest) expect(longestWord(side)).toBeLessThanOrEqual(longestWord(other))
    }
  })

  it('renders every spoke label with PolarWordTick and gives the radar the leftover room', () => {
    const { chart, angle } = renderChart()
    expect(chart.outerRadius).toBe('100%')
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
