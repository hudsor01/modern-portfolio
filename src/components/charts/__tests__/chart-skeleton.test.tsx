// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, cleanup, fireEvent, screen } from '@testing-library/react'
const reloadPage = vi.hoisted(() => vi.fn())
vi.mock('@/lib/chunk-recovery', () => ({ reloadPage }))

import { CHART_BOX, ChartSkeleton } from '../chart-skeleton'
import { ChartLoadError } from '../chart-load-error'

describe('CHART_BOX', () => {
  it.each(['sm', 'md', 'lg', 'xl'] as const)('%s is a bounded responsive box', (size) => {
    const box = CHART_BOX[size]
    expect(box).toContain('w-full')
    expect(box).toContain('aspect-4/3')
    expect(box).toContain('sm:aspect-video')
    expect(box).toContain(`min-h-(--chart-height-${size})`)
    expect(box).toContain('max-h-(--chart-height-')
  })
})

describe('ChartSkeleton', () => {
  beforeEach(() => cleanup())

  it('renders the lg box, hidden from AT, without the old 300px literal', () => {
    const { container } = render(<ChartSkeleton height="lg" />)
    const el = container.firstElementChild as HTMLElement
    expect(el.getAttribute('aria-hidden')).toBe('true')
    expect(el.className).toContain(CHART_BOX.lg)
    expect(el.className).toContain('animate-pulse bg-muted rounded-lg')
    expect(el.className).not.toContain('h-[300px]')
  })

  it('defaults to md', () => {
    const { container } = render(<ChartSkeleton />)
    expect((container.firstElementChild as HTMLElement).className).toContain(CHART_BOX.md)
  })
})

describe('ChartLoadError', () => {
  beforeEach(() => {
    cleanup()
    reloadPage.mockClear()
  })

  it('shows the message and one Reload button that reloads once', () => {
    render(<ChartLoadError />)
    expect(screen.getByText('Failed to load chart')).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('stacks its content centred with padding', () => {
    const { container } = render(<ChartLoadError />)
    const root = container.firstElementChild as HTMLElement
    for (const token of ['flex-col', 'gap-3', 'px-4', 'text-center']) {
      expect(root.classList.contains(token)).toBe(true)
    }
  })

  it.each(['sm', 'md', 'lg'] as const)('uses the %s box', (size) => {
    const { container } = render(<ChartLoadError height={size} />)
    expect((container.firstElementChild as HTMLElement).className).toContain(CHART_BOX[size])
  })
})
