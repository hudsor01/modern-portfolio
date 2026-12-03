// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

vi.mock(
  '@/components/charts/lazy-charts',
  async () => (await import('./_helpers')).titledLazyCharts
)

vi.mock('recharts', async () => (await import('./_helpers')).lineModule)

import { type AxisTickFormatter, captured, type Props, resetCaptured } from './_helpers'
import TransactionVolumeChart, { transactionTooltipFormatter } from '../TransactionVolumeChart'

const data = [
  { year: 2025, total_revenue: 2_000_000, total_transactions: 9_000, total_commissions: 800_000 },
  {
    year: 2026,
    total_revenue: 3_600_000,
    total_transactions: 12_000,
    total_commissions: 1_200_000,
  },
]

describe('TransactionVolumeChart', () => {
  beforeEach(() => {
    cleanup()
    resetCaptured()
  })

  it('renders the title and a transactions line', () => {
    render(<TransactionVolumeChart data={data} />)
    expect(screen.getByText('Transaction Volume')).toBeTruthy()
    expect(captured.lines.map((l) => l.dataKey)).toEqual(['transactions'])
  })

  it('formats ticks with compact numbers', () => {
    render(<TransactionVolumeChart data={data} />)
    const axis = captured.axes[0] as Props
    expect((axis.tickFormatter as AxisTickFormatter)(1200)).toBe('1.2K')
  })

  it('renders the empty state', () => {
    render(<TransactionVolumeChart data={[]} />)
    expect(screen.getAllByText('No data available').length).toBeGreaterThan(0)
  })

  it('wires a real tooltip whose formatter yields the Transactions row', () => {
    render(<TransactionVolumeChart data={data} />)
    expect(captured.tooltips).toHaveLength(1)
    const formatter = captured.tooltips[0]?.formatter as typeof transactionTooltipFormatter
    expect(formatter).toBe(transactionTooltipFormatter)
    expect(formatter(12_000)).toEqual(['12,000', 'Transactions'])
  })
})
