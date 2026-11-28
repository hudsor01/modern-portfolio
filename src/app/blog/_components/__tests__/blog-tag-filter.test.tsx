// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CONTROL_HOVER } from '@/components/ui/control'
import { BlogTagFilter } from '../blog-tag-filter'

const tags = ['All', 'RevOps', 'Sales']
const pressed = (name: RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed')

describe('BlogTagFilter', () => {
  afterEach(() => cleanup())

  it('marks only the selected tag as pressed', () => {
    render(<BlogTagFilter tags={tags} selectedTag="All" onTagChange={vi.fn()} />)
    expect(pressed(/^All\b/)).toBe('true')
    expect(pressed(/^RevOps\b/)).toBe('false')
    expect(pressed(/^Sales\b/)).toBe('false')
  })

  it('calls onTagChange once with the clicked tag', () => {
    const onTagChange = vi.fn()
    render(<BlogTagFilter tags={tags} selectedTag="All" onTagChange={onTagChange} />)
    fireEvent.click(screen.getByRole('button', { name: /^RevOps\b/ }))
    expect(onTagChange).toHaveBeenCalledTimes(1)
    expect(onTagChange).toHaveBeenCalledWith('RevOps')
  })

  it('flips aria-pressed when the selected tag changes', () => {
    const { rerender } = render(
      <BlogTagFilter tags={tags} selectedTag="All" onTagChange={vi.fn()} />
    )
    rerender(<BlogTagFilter tags={tags} selectedTag="RevOps" onTagChange={vi.fn()} />)
    expect(pressed(/^RevOps\b/)).toBe('true')
    expect(pressed(/^All\b/)).toBe('false')
  })

  it('renders type=button buttons and the tag count', () => {
    render(
      <BlogTagFilter tags={tags} selectedTag="All" tagCounts={{ All: 25 }} onTagChange={vi.fn()} />
    )
    for (const b of screen.getAllByRole('button')) expect(b.getAttribute('type')).toBe('button')
    // jsdom concatenates the flex-item spans without a space ("All25"), so no word boundary here
    expect(screen.getByRole('button', { name: /^All/ }).textContent).toBe('All25')
  })

  // One pill role: unselected chips take CONTROL_HOVER.pill; the selected chip is inert,
  // matching the current page link and the selected scorecard option.
  it('hovers only unselected chips', () => {
    render(<BlogTagFilter tags={tags} selectedTag="RevOps" onTagChange={vi.fn()} />)
    const hovers = (name: RegExp) =>
      screen
        .getByRole('button', { name })
        .className.split(/\s+/)
        .filter((t) => t.startsWith('hover:'))
    expect(hovers(/^RevOps\b/)).toEqual([])
    for (const name of [/^All\b/, /^Sales\b/]) {
      expect(hovers(name).sort()).toEqual(CONTROL_HOVER.pill.split(' ').sort())
    }
  })

  // A fixed-height md pill: the label must not wrap inside its 40px box.
  it('renders each chip as a fixed md pill that does not wrap', () => {
    render(<BlogTagFilter tags={tags} selectedTag="All" onTagChange={vi.fn()} />)
    for (const b of screen.getAllByRole('button')) {
      expect(b.className.split(/\s+/)).toEqual(
        expect.arrayContaining(['h-control-md', 'rounded-full', 'whitespace-nowrap', 'max-w-full'])
      )
    }
  })

  // IN-04: a long DB category name must not overflow the 390px row. The pill is capped at
  // the row width and the label truncates; the count stays whole and the accessible name
  // is still the full name (truncate is visual only).
  it('truncates a long label inside the pill and keeps the full accessible name', () => {
    const long = 'Revenue Operations and Go-To-Market Systems Architecture for Scaling Teams'
    render(
      <BlogTagFilter
        tags={[long]}
        selectedTag=""
        tagCounts={{ [long]: 12 }}
        onTagChange={vi.fn()}
      />
    )
    const button = screen.getByRole('button', { name: new RegExp(`^${long}`) })
    const [label, count] = [...button.children] as HTMLElement[]
    expect(label!.textContent).toBe(long)
    expect(label!.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
    // REVIEW-3 IN-04: the truncated label shows the full name on hover, and the title
    // does not change the button's accessible name: still the visible text, the label then
    // the count (jsdom joins the spans without a space, as above).
    expect(label!.getAttribute('title')).toBe(long)
    expect(screen.getByRole('button', { name: `${long}12` })).toBe(button)
    expect(count!.textContent).toBe('12')
    expect(count!.className.split(/\s+/)).toContain('shrink-0')
  })
})
