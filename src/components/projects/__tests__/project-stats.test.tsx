// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { STAT_LABELS, type StatKey } from '@/lib/stats'
import { ProjectStats } from '../project-stats'

// Tile children: icon box, value, label. Only the Case Studies value is checked here.
function caseStudiesValue(root: HTMLElement): string {
  const tile = root.querySelectorAll('[data-testid="project-stat-tile"]')[3]
  const text = tile?.children[1]?.textContent ?? ''
  expect(text).not.toContain('+')
  return text
}

describe('ProjectStats', () => {
  beforeEach(() => {
    cleanup()
  })

  it('renders the static stats and shows the exact totalProjects in the last card', () => {
    render(<ProjectStats totalProjects={13} />)
    expect(screen.getByText('Partner Revenue Managed')).toBeTruthy()
    expect(screen.getByText('Transaction Growth')).toBeTruthy()
    expect(screen.getByText('Network Growth')).toBeTruthy()
    expect(screen.getByText('Case Studies')).toBeTruthy()
    expect(caseStudiesValue(document.body)).toBe('13')
  })

  it('renders 4 cards in non-loading state', () => {
    const { container } = render(<ProjectStats totalProjects={5} />)
    // Each card sits inside the outer grid div — assert by counting them
    const grid = container.querySelector('.grid')
    expect(grid).toBeTruthy()
    expect(grid?.children.length).toBe(4)
  })

  it('renders each tile as a plain Card', () => {
    const { container } = render(<ProjectStats totalProjects={5} />)
    const tiles = container.querySelectorAll('[data-slot="card"]')
    expect(tiles.length).toBe(4)
    // e2e/hover-states.spec.ts selects all four tiles by this id ("Case Studies" has no data-stat).
    expect(container.querySelectorAll('[data-testid="project-stat-tile"]')).toHaveLength(4)
    for (const t of tiles) {
      expect(t.classList.contains('rounded-card')).toBe(true)
      expect(t.classList.contains('hover-lift')).toBe(false)
      expect([...t.classList].some((c) => c.includes('hover:'))).toBe(false)
    }
  })

  it('shows the exact case studies count when totalProjects changes', () => {
    const { container, rerender } = render(<ProjectStats totalProjects={11} />)
    expect(caseStudiesValue(container)).toBe('11')
    rerender(<ProjectStats totalProjects={20} />)
    expect(caseStudiesValue(container)).toBe('20')
  })

  it('tags each headline stat once with its canonical label', () => {
    const { container } = render(<ProjectStats totalProjects={13} />)
    const keys: StatKey[] = ['revenue', 'transaction-growth', 'network-growth']
    for (const key of keys) {
      expect(container.querySelectorAll(`[data-stat="${key}"]`).length).toBe(1)
      expect(container.querySelector(`[data-stat-label="${key}"]`)?.textContent).toBe(
        STAT_LABELS[key]
      )
    }
    expect(container.querySelectorAll('[data-stat]').length).toBe(3)
  })

  it('uses the sans semibold tabular value style', () => {
    const { container } = render(<ProjectStats totalProjects={13} />)
    const el = container.querySelector('[data-stat="revenue"]')
    expect(el?.className).toContain('font-sans')
    expect(el?.className).toContain('font-semibold')
    expect(el?.className).toContain('tabular-nums')
    expect(el?.className).not.toContain('font-mono')
    expect(el?.className).not.toContain('font-bold')
  })
})
