// @vitest-environment jsdom
import { cloneElement, isValidElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

// Stand-in for recharts' Tooltip: render the `content` element the way
// recharts does (cloneElement(content, props)) with the first slice active.
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Pie: () => null,
  Cell: () => null,
  Tooltip: ({ content }: { content: unknown }) =>
    isValidElement(content)
      ? cloneElement(content, {
          active: true,
          payload: [{ payload: { name: 'Organic Search', value: 50 } }],
        } as never)
      : null,
}))
vi.mock('@/components/charts/lazy-charts', () => ({
  LazyPieChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

import LeadSourcePieChart, { SLICE_PAINTS } from '../LeadSourcePieChart'
import { contrast, oklchToSrgb, over, readGlobalsCss, tokenSpec } from '@/lib/__tests__/color-math'

beforeEach(() => {
  cleanup()
})

describe('LeadSourcePieChart', () => {
  it('passes the summed slice total into the tooltip', () => {
    render(
      <LeadSourcePieChart
        data={[
          { name: 'Organic Search', value: 50 },
          { name: 'Referral', value: 150 },
        ]}
      />
    )
    // 50 / (50 + 150) = 25.0%. The legend shows the same share, so scope to
    // the tooltip's "Share:" line.
    expect(screen.getByText('Share:', { exact: false }).textContent).toBe('Share: 25.0%')
  })
  it('lists every slice in the legend grid, not only the first four', () => {
    const names = [
      'Organic Search',
      'Referral',
      'Email',
      'Paid Social',
      'Direct',
      'Events',
      'Partners',
    ]
    render(<LeadSourcePieChart data={names.map((name, i) => ({ name, value: 10 + i }))} />)
    for (const name of names.slice(1)) expect(screen.getByText(name)).toBeTruthy()
  })
})

describe('LeadSourcePieChart slice paints', () => {
  const css = readGlobalsCss()
  const prop = (fill: string) => /^var\((--color-[a-z0-9-]+)\)$/.exec(fill)?.[1] as string
  const key = (p: (typeof SLICE_PAINTS)[number]) =>
    `${tokenSpec(css, prop(p.fill))}@${p.fillOpacity}`

  it('covers the 7 live lead sources with pairwise distinct paints', () => {
    expect(SLICE_PAINTS).toHaveLength(7)
    expect(new Set(SLICE_PAINTS.map(key)).size).toBe(7)
  })

  it('never puts chart-1 next to chart-5, including the wraparound', () => {
    const navy = new Set(['--color-chart-1', '--color-chart-5'])
    SLICE_PAINTS.forEach((paint, i) => {
      const next = SLICE_PAINTS[(i + 1) % SLICE_PAINTS.length] as (typeof SLICE_PAINTS)[number]
      const pair = new Set([prop(paint.fill), prop(next.fill)])
      expect(pair.size === 2 && [...pair].every((p) => navy.has(p)), `${i}`).toBe(false)
    })
  })

  it('every paint, tints included, reaches 3:1 against the card', () => {
    const card = oklchToSrgb(tokenSpec(css, '--color-card'))
    for (const paint of SLICE_PAINTS) {
      const rgb = over(oklchToSrgb(tokenSpec(css, prop(paint.fill))), card, paint.fillOpacity)
      expect(contrast(rgb, card), key(paint)).toBeGreaterThanOrEqual(3)
    }
  })
})
