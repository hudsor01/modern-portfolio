// @vitest-environment jsdom
import { cloneElement, isValidElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

// Stand-in for recharts' Tooltip: render the `content` element the way
// recharts does (cloneElement(content, props)), with the first slice active unless a
// test turns the tooltip off.
const tooltip = vi.hoisted(() => ({ active: true }))
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Pie: () => null,
  Cell: () => null,
  Tooltip: ({ content }: { content: unknown }) =>
    isValidElement(content)
      ? cloneElement(content, {
          active: tooltip.active,
          payload: [{ payload: { name: 'Organic Search', value: 50 } }],
        } as never)
      : null,
}))
vi.mock('@/components/charts/lazy-charts', () => ({
  LazyPieChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

import LeadSourcePieChart from '../LeadSourcePieChart'
import { LeadSourceLegend } from '../LeadSourceLegend'
import { SLICE_PAINTS } from '../lead-source-paints'
import {
  contrast,
  deltaEOk,
  MIN_DELTA_E,
  oklchToSrgb,
  over,
  readGlobalsCss,
  tokenSpec,
} from '@/lib/__tests__/color-math'

beforeEach(() => {
  cleanup()
  tooltip.active = true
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
    // 50 / (50 + 150) = 25.0%.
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
    // Tooltip off, so each name can only come from the legend grid (getByText also
    // fails on a second match).
    tooltip.active = false
    render(<LeadSourceLegend data={names.map((name, i) => ({ name, value: 10 + i }))} />)
    for (const name of names) expect(screen.getByText(name)).toBeTruthy()
  })
  it('keeps the share and growth text in each legend item', () => {
    render(
      <LeadSourceLegend
        data={[
          { name: 'Organic Search', value: 50, growth: '+12%' },
          { name: 'Referral', value: 150, growth: '+3%' },
        ]}
      />
    )
    expect(screen.getByText('25.0% • +12%')).toBeTruthy()
    expect(screen.getByText('75.0% • +3%')).toBeTruthy()
  })
  it('renders no legend inside the lazy pie module, so its box matches the skeleton', () => {
    tooltip.active = false
    render(<LeadSourcePieChart data={[{ name: 'Organic Search', value: 50 }]} />)
    expect(screen.queryByText('Organic Search')).toBeNull()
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

  const card = oklchToSrgb(tokenSpec(css, '--color-card'))
  const shown = (p: (typeof SLICE_PAINTS)[number]) =>
    over(oklchToSrgb(tokenSpec(css, prop(p.fill))), card, p.fillOpacity)

  it('never uses chart-5, which is too close to chart-1 to share a pie', () => {
    const chart5 = tokenSpec(css, '--color-chart-5')
    for (const paint of SLICE_PAINTS) expect(tokenSpec(css, prop(paint.fill))).not.toBe(chart5)
  })

  it('every pair of slices is visibly distinct over the card', () => {
    SLICE_PAINTS.forEach((a, i) => {
      for (const b of SLICE_PAINTS.slice(i + 1)) {
        expect(deltaEOk(shown(a), shown(b)), `${key(a)} vs ${key(b)}`).toBeGreaterThanOrEqual(
          MIN_DELTA_E
        )
      }
    })
  })

  it('every paint, tints included, reaches 3:1 against the card', () => {
    for (const paint of SLICE_PAINTS) {
      expect(contrast(shown(paint), card), key(paint)).toBeGreaterThanOrEqual(3)
    }
  })
})
