import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { trackedEvent } from '@/components/analytics/track-clicks'
import { Card } from '../card'
import { CardLink, STRETCHED_CARD } from '../card-link'
import { FOCUS_PROXY } from '../control'

const classesOf = (el: Element) => el.className.split(/\s+/).filter(Boolean)

describe('CardLink', () => {
  it('is one link named by its text, with the marker and the overlay classes', () => {
    render(
      <CardLink href="/x" data-track="Post Click" data-track-location="blog-index">
        A title
      </CardLink>
    )
    expect(screen.getAllByRole('link')).toHaveLength(1)
    const link = screen.getByRole('link', { name: 'A title' })
    expect(link.getAttribute('data-card-link')).toBe('')
    expect(link.hasAttribute('aria-label')).toBe(false)
    expect(link.hasAttribute('aria-labelledby')).toBe(false)
    expect(link.getAttribute('href')).toBe('/x')
    const cls = classesOf(link)
    for (const c of [
      '[font-weight:inherit]',
      'after:absolute',
      'after:inset-0',
      "after:content-['']",
    ]) {
      expect(cls, c).toContain(c)
    }
  })

  it('merges a caller className and passes aria-describedby through', () => {
    render(
      <CardLink href="/x" className="mine" aria-describedby="d">
        T
      </CardLink>
    )
    const link = screen.getByRole('link')
    expect(classesOf(link)).toEqual(expect.arrayContaining(['mine', 'after:absolute']))
    expect(link.getAttribute('aria-describedby')).toBe('d')
  })

  it('STRETCHED_CARD is group + relative + FOCUS_PROXY', () => {
    expect(STRETCHED_CARD.split(' ').sort()).toEqual(
      ['group', 'relative', ...FOCUS_PROXY.split(' ')].sort()
    )
  })

  it('works as the related-reading shape: article[data-slot=card] with one link in the heading', () => {
    const { container } = render(
      <Card asChild lift padding="md" className={STRETCHED_CARD}>
        <article>
          <h3>
            <CardLink href="/blog/a">T</CardLink>
          </h3>
          <p>Excerpt</p>
        </article>
      </Card>
    )
    const article = container.querySelector('article[data-slot="card"]')
    expect(article).not.toBeNull()
    const cls = classesOf(article as Element)
    for (const c of [...STRETCHED_CARD.split(' '), 'hover-lift']) expect(cls, c).toContain(c)
    expect(article?.querySelectorAll('a')).toHaveLength(1)
    const link = screen.getByRole('link', { name: 'T' })
    expect(link.closest('h3')).not.toBeNull()
    expect(link.contains(screen.getByText('Excerpt'))).toBe(false)
    expect(link.closest('p')).toBeNull()
  })

  it('trackedEvent resolves on the link and on an element inside it (D-07)', () => {
    render(
      <CardLink href="/x" data-track="Post Click" data-track-location="blog-index">
        <span data-testid="inner">T</span>
      </CardLink>
    )
    const expected = {
      name: 'Post Click',
      data: { location: 'blog-index', target: '/x' },
    }
    expect(trackedEvent(screen.getByRole('link'))).toEqual(expected)
    expect(trackedEvent(screen.getByTestId('inner'))).toEqual(expected)
  })
})
