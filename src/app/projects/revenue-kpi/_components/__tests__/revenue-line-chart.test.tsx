// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

type Props = Record<string, unknown>
type AxisTickFormatter = (value: number) => string

const captured = vi.hoisted(() => ({
  axes: [] as Props[],
  lines: [] as Props[],
  tooltips: [] as Props[],
}))

vi.mock('@/components/charts/lazy-charts', () => ({
  LazyLineChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ChartWrapper: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ChartGrid: () => null,
  ChartXAxis: () => null,
  ChartYAxis: (props: Props) => {
    captured.axes.push(props)
    return null
  },
  StandardTooltip: (props: Props) => {
    captured.tooltips.push(props)
    return null
  },
}))

vi.mock('recharts', async (importOriginal) => ({
  // DefaultTooltipContent stays real so the tooltip rows render as Recharts draws them.
  ...(await importOriginal<typeof import('recharts')>()),
  Line: (props: Props) => {
    captured.lines.push(props)
    return null
  },
  Legend: () => null,
}))

import RevenueLineChart, { RevenueTooltipContent } from '../RevenueLineChart'
import { tooltipProps } from '@/lib/charts'

const data = [
  { year: 2024, total_revenue: 1_000_000, total_transactions: 5_000, total_commissions: 400_000 },
  { year: 2025, total_revenue: 2_000_000, total_transactions: 9_000, total_commissions: 800_000 },
  {
    year: 2026,
    total_revenue: 3_600_000,
    total_transactions: 12_000,
    total_commissions: 1_200_000,
  },
]

describe('RevenueLineChart dual axis', () => {
  beforeEach(() => {
    cleanup()
    captured.axes.length = 0
    captured.lines.length = 0
    captured.tooltips.length = 0
  })

  it('renders a left and a right Y axis', () => {
    render(<RevenueLineChart data={data} />)
    const ids = captured.axes.map((a) => a.yAxisId)
    expect(ids).toContain('left')
    expect(ids).toContain('right')
    const right = captured.axes.find((a) => a.yAxisId === 'right')
    expect(right?.orientation).toBe('right')
  })

  it('has no transactions series', () => {
    render(<RevenueLineChart data={data} />)
    expect(captured.lines.map((l) => l.dataKey)).not.toContain('transactions')
  })

  it('binds every series to an axis', () => {
    render(<RevenueLineChart data={data} />)
    const byKey = Object.fromEntries(captured.lines.map((l) => [l.dataKey as string, l.yAxisId]))
    expect(byKey).toEqual({ revenue: 'left', commissions: 'right' })
  })

  it('formats ticks compactly and labels both axes', () => {
    render(<RevenueLineChart data={data} />)
    const left = captured.axes.find((a) => a.yAxisId === 'left') as Props
    const right = captured.axes.find((a) => a.yAxisId === 'right') as Props
    expect((left.tickFormatter as AxisTickFormatter)(3.6)).toBe('$3.6M')
    expect((right.tickFormatter as AxisTickFormatter)(1.2)).toBe('$1.2M')
    expect((left.label as { value: string }).value).toBe('Revenue')
    expect((right.label as { value: string }).value).toBe('Commissions')
  })

  it('wires a real tooltip whose content renders human rows from the hovered datum', () => {
    render(<RevenueLineChart data={data} />)
    expect(captured.tooltips).toHaveLength(1)
    const { content } = captured.tooltips[0] as { content: typeof RevenueTooltipContent }
    expect(content).toBe(RevenueTooltipContent)

    const point = {
      name: '2026',
      value: 3.6,
      revenue: 3.6,
      commissions: 1.2,
      growth: 80,
      period: new Date(Date.UTC(2026, 0, 1)),
    }
    const { container } = render(
      content({
        active: true,
        label: '2026',
        payload: [
          {
            payload: point,
            value: 3.6,
            name: 'Revenue',
            dataKey: 'revenue',
            color: 'var(--color-chart-1)',
          },
        ],
      }) as React.ReactElement
    )
    const rows = [...container.querySelectorAll('.recharts-tooltip-item')].map((li) => [
      li.querySelector('.recharts-tooltip-item-name')?.textContent,
      li.querySelector('.recharts-tooltip-item-value')?.textContent,
    ])
    expect(rows).toEqual([
      ['Revenue', '$3.6M'],
      ['Commissions', '$1.2M'],
      ['Growth', '80.0%'],
    ])
    expect(screen.getByText('2026')).toBeTruthy()
    // Row text uses the shared neutral tooltip colour, never a series colour.
    for (const li of container.querySelectorAll<HTMLElement>('.recharts-tooltip-item')) {
      expect(li.style.color).toBe(tooltipProps.itemStyle.color)
    }
  })

  it('omits the growth row for the first year and renders nothing when inactive', () => {
    const first = {
      name: '2024',
      value: 1,
      revenue: 1,
      commissions: 0.4,
      growth: 0,
      period: new Date(Date.UTC(2024, 0, 1)),
    }
    const entry = {
      payload: first,
      value: 1,
      name: 'Revenue',
      dataKey: 'revenue' as const,
      color: 'var(--color-chart-1)',
    }
    const { container } = render(
      RevenueTooltipContent({ active: true, label: '2024', payload: [entry] }) as React.ReactElement
    )
    const names = [...container.querySelectorAll('.recharts-tooltip-item-name')].map(
      (n) => n.textContent
    )
    expect(names).toEqual(['Revenue', 'Commissions'])
    expect(RevenueTooltipContent({ active: false, payload: [entry] })).toBeNull()
  })
})
