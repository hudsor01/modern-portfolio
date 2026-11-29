// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

type Props = Record<string, unknown>

const captured = vi.hoisted(() => ({ lines: [] as Props[] }))

vi.mock('@/components/charts/lazy-charts', () => ({
  LazyComposedChart: ({ children }: { children: ReactNode }) => (
    <div data-testid="composed">{children}</div>
  ),
}))

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children, ...props }: Props & { children: ReactNode }) => (
    <div data-testid="responsive" data-width={props.width} data-height={props.height}>
      {children}
    </div>
  ),
  Line: (props: Props) => {
    captured.lines.push(props)
    return null
  },
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}))

import { TrendsChart } from '../TrendsChart'

const data = [
  { month: 'Jan', leads: 120, conversions: 30 },
  { month: 'Feb', leads: 140, conversions: 36 },
]

describe('TrendsChart', () => {
  beforeEach(() => {
    cleanup()
    captured.lines.length = 0
  })

  it('fills the ChartContainer box: full-size root, 100% ResponsiveContainer', () => {
    const { container } = render(<TrendsChart data={data} />)
    const root = container.firstElementChild as HTMLElement
    expect(root.className).toBe('h-full w-full')
    const responsive = screen.getByTestId('responsive')
    expect(responsive.parentElement).toBe(root)
    expect(responsive.dataset.width).toBe('100%')
    expect(responsive.dataset.height).toBe('100%')
  })

  it('renders no heading of its own (the ChartContainer owns the title)', () => {
    render(<TrendsChart data={data} />)
    expect(screen.queryAllByRole('heading')).toEqual([])
  })

  it('names both series for the legend', () => {
    render(<TrendsChart data={data} />)
    expect(captured.lines.map((l) => [l.dataKey, l.name])).toEqual([
      ['leads', 'Leads'],
      ['conversions', 'Conversions'],
    ])
  })
})
