// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { Footer } from '../footer'

describe('Footer headings', () => {
  beforeEach(() => {
    cleanup()
  })

  afterEach(async () => {
    cleanup()
    // Let queued React scheduler tasks drain before the environment is torn down.
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('renders three labelled navs with quiet uppercase sans headings', () => {
    const { container } = render(<Footer />)
    const navs = Array.from(container.querySelectorAll('nav[aria-label]'))
    expect(navs.map((n) => n.getAttribute('aria-label'))).toEqual([
      'Explore',
      'Revenue Operations',
      'Popular guides',
    ])
    for (const nav of navs) {
      const headings = nav.querySelectorAll('h2')
      expect(headings.length).toBe(1)
      const h = headings[0]
      expect(h?.textContent).toBe(nav.getAttribute('aria-label'))
      for (const c of [
        'text-xs',
        'font-semibold',
        'uppercase',
        'tracking-wider',
        'text-muted-foreground',
      ]) {
        expect(h?.classList.contains(c)).toBe(true)
      }
      // wraps at 320 (column 132px, 'Revenue Operations' about 138px) instead of running past its grid cell; one line from 360 up (25.1 audit)
      expect(h?.classList.contains('whitespace-nowrap')).toBe(false)
      expect(h?.classList.contains('text-foreground')).toBe(false)
      // font-sans = theme token --font-sans (Spline first); without it the base heading rule applies Playfair.
      expect(h?.classList.contains('font-sans')).toBe(true)
    }
  })

  it('Explore lists About, Projects, Tools, Resume, Contact; Revenue Operations keeps both tools', () => {
    const { container } = render(<Footer />)
    const pairs = (label: string) =>
      Array.from(container.querySelectorAll(`nav[aria-label="${label}"] a`)).map((a) => [
        a.textContent,
        a.getAttribute('href'),
      ])
    expect(pairs('Explore')).toEqual([
      ['About', '/about'],
      ['Projects', '/projects'],
      ['Tools', '/tools'],
      ['Resume', '/resume'],
      ['Contact', '/contact'],
    ])
    const revops = pairs('Revenue Operations').map(([, href]) => href)
    expect(revops).toContain('/tools/pipeline-coverage-calculator')
    expect(revops).toContain('/tools/revops-maturity-scorecard')
  })

  it('fills the mobile two-column grid: the odd last section spans the row, from md it is one column', () => {
    const { container } = render(<Footer />)
    const navs = Array.from(container.querySelectorAll('nav[aria-label]'))
    const spans = navs.map((n) => n.classList.contains('col-span-2'))
    // brand cell spans 2; sections: [Explore, Revenue Operations] pair up, Popular guides spans the row
    expect(spans).toEqual([false, false, true])
    expect(navs[2]?.classList.contains('md:col-span-1')).toBe(true)
    const brand = container.querySelector('.col-span-2.md\\:col-span-1')
    expect(brand).not.toBeNull()
    // the brand cell spans both section rows from md, where it sits beside the sections
    expect(brand?.classList.contains('md:row-span-2')).toBe(true)
  })

  it('aligns side-by-side section lists: each section is a two-row subgrid (25.1 audit)', () => {
    const { container } = render(<Footer />)
    const navs = Array.from(container.querySelectorAll('nav[aria-label]'))
    for (const nav of navs) {
      for (const c of ['row-span-2', 'grid', 'grid-rows-subgrid', 'items-start', 'gap-y-3']) {
        expect(nav.classList.contains(c), `${nav.getAttribute('aria-label')} ${c}`).toBe(true)
      }
      // heading-to-list space comes from the subgrid gap only; a margin on the list would add to it
      const ul = nav.querySelector('ul')
      expect(ul?.className).not.toMatch(/(?:^|\s)m[ty]?-/)
      expect(Array.from(nav.children).map((c) => c.tagName)).toEqual(['H2', 'UL'])
    }
  })
})
