// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { ProjectCTASection } from '../project-cta-section'

describe('ProjectCTASection', () => {
  it('renders no stats bar', () => {
    const { container } = render(<ProjectCTASection />)
    const text = container.textContent ?? ''
    expect(text).not.toContain('$4.8M+')
    expect(text).not.toContain('432%')
    expect(text).not.toContain('Case Studies')
    expect(container.querySelector('[data-stat]')).toBeNull()
  })

  it('uses the CTA rhythm as padding, not margins', () => {
    const { container } = render(<ProjectCTASection />)
    const section = container.querySelector('section')
    expect(section?.getAttribute('data-rhythm')).toBe('cta')
    expect(section?.className.split(/\s+/)).toEqual(SECTION_RHYTHM.cta.split(' '))
    expect(section?.className).not.toMatch(/\bm[tb]-/)
  })

  it('renders all three CTA cards as lifted Card links with one radius', () => {
    const { container } = render(<ProjectCTASection />)
    const cards = [...container.querySelectorAll('a[data-slot="card"]')]
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['/about', '/blog', '/contact'])
    for (const card of cards) {
      const classes = card.className.split(/\s+/)
      expect(classes).toContain('rounded-card')
      expect(classes).toContain('hover-lift')
      expect(classes).toContain('hover:border-primary/40')
      expect(classes.filter((c) => /^rounded-(?:md|lg|xl|2xl|3xl)$/.test(c))).toEqual([])
      expect(classes.filter((c) => /^hover:(?:-translate-y-|shadow-lg)/.test(c))).toEqual([])
    }
  })

  it('keeps the contact card tint and 2px border in place of the Card defaults', () => {
    const { container } = render(<ProjectCTASection />)
    const classes = (container.querySelector('a[href="/contact"]')?.className ?? '').split(/\s+/)
    expect(classes).toContain('bg-primary/5')
    expect(classes).toContain('border-2')
    expect(classes).not.toContain('bg-card')
    expect(classes).not.toContain('border')
  })
})
