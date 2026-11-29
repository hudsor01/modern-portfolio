// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'

type Props = Record<string, unknown>

const captured = vi.hoisted(() => ({ tooltips: [] as Props[] }))

vi.mock('@/components/charts/text-metrics', () => ({
  useTextMetrics: () => ({ width: (w: string) => w.length * 6, ascent: 12, descent: 3 }),
}))

vi.mock('@/components/charts/lazy-charts', () => ({
  LazyRadarChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PolarGrid: () => null,
  PolarAngleAxis: () => null,
  PolarRadiusAxis: () => null,
  Radar: () => null,
  Legend: () => null,
  usePlotArea: () => undefined,
  useMargin: () => undefined,
  Tooltip: (props: Props) => {
    captured.tooltips.push(props)
    return null
  },
}))

vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
  width: 220,
  height: 350,
} as DOMRect)

import OperationalMetricsChart, { formatRadarValue } from '../OperationalMetricsChart'
import { tooltipProps } from '@/lib/charts'

describe('OperationalMetricsChart tooltip', () => {
  beforeEach(() => {
    cleanup()
    captured.tooltips.length = 0
  })

  it('formats radar scores as one-decimal percentages', () => {
    expect(formatRadarValue(89.7)).toBe('89.7%')
    expect(formatRadarValue(85)).toBe('85.0%')
    expect(formatRadarValue(undefined)).toBe('0.0%')
  })

  it('renders one Recharts Tooltip with the neutral tooltip props and that formatter', () => {
    render(<OperationalMetricsChart />)
    expect(captured.tooltips).toHaveLength(1)
    const [tooltip] = captured.tooltips
    expect(tooltip?.formatter).toBe(formatRadarValue)
    expect(tooltip?.itemStyle).toBe(tooltipProps.itemStyle)
    expect(tooltip?.labelStyle).toBe(tooltipProps.labelStyle)
    expect(tooltip?.contentStyle).toBe(tooltipProps.contentStyle)
  })
})
