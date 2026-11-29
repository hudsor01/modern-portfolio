// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'

// ResponsiveContainer measures its parent, which jsdom reports as 0x0; pass children through.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

import { ChartFrame, ChartTooltipContent } from '../chart'

const config = {
  revenue: { label: 'Revenue', color: 'var(--color-chart-1)' },
  count: { label: 'Deals', color: 'var(--color-chart-2)' },
}

const payload = [
  { dataKey: 'revenue', name: 'revenue', value: 1200, payload: {}, color: 'var(--color-chart-1)' },
  { dataKey: 'count', name: 'count', value: 12, payload: {}, color: 'var(--color-chart-2)' },
]

const slots = (root: HTMLElement, slot: string) =>
  [...root.querySelectorAll(`[data-slot="${slot}"]`)].map((n) => (n.textContent ?? '').trim())

describe('ChartTooltipContent slots (read by e2e/chart-colors.spec.ts)', () => {
  beforeEach(() => cleanup())
  afterEach(async () => {
    cleanup()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('marks each default row and its name and value', () => {
    const { container } = render(
      <ChartFrame config={config}>
        <ChartTooltipContent active payload={payload} label="revenue" />
      </ChartFrame>
    )
    expect(slots(container, 'chart-tooltip-label')).toEqual(['Revenue'])
    expect(slots(container, 'chart-tooltip-item')).toHaveLength(2)
    expect(slots(container, 'chart-tooltip-name')).toEqual(['Revenue', 'Deals'])
    expect(slots(container, 'chart-tooltip-value')).toEqual(['1,200', '12'])
  })

  it('marks formatter rows as items without name/value slots', () => {
    const { container } = render(
      <ChartFrame config={config}>
        <ChartTooltipContent
          active
          payload={payload}
          hideLabel
          formatter={(value, name) => (
            <span>
              {name}: {value}
            </span>
          )}
        />
      </ChartFrame>
    )
    expect(slots(container, 'chart-tooltip-item')).toEqual(['revenue: 1200', 'count: 12'])
    expect(slots(container, 'chart-tooltip-name')).toEqual([])
    expect(slots(container, 'chart-tooltip-value')).toEqual([])
  })
})
