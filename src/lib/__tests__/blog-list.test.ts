// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CATEGORY_CHIP_CLASSES,
  DEFAULT_CHIP_LABEL,
  getCategoryChipLabel,
  resolveListCovers,
} from '../blog-list'
import { ogPostUrl } from '../blog-cover-url'

describe('getCategoryChipLabel', () => {
  it('prefers the category', () => {
    expect(getCategoryChipLabel({ categoryName: 'Forecasting', tags: [{ name: 'X' }] })).toBe(
      'Forecasting'
    )
  })

  it('falls back to the first tag', () => {
    expect(getCategoryChipLabel({ categoryName: null, tags: [{ name: 'Pipeline' }] })).toBe(
      'Pipeline'
    )
    expect(getCategoryChipLabel({ categoryName: '', tags: [{ name: 'Pipeline' }] })).toBe(
      'Pipeline'
    )
  })

  it('falls back to the default label', () => {
    expect(DEFAULT_CHIP_LABEL).toBe('Revenue Operations')
    expect(getCategoryChipLabel({ categoryName: null, tags: [] })).toBe('Revenue Operations')
  })
})

type P = { slug: string; featuredImage: string | null }
const card = (slug: string) => ogPostUrl(slug, 'card')

describe('resolveListCovers', () => {
  it('replaces second and later duplicates only', () => {
    const posts: P[] = [
      { slug: 'a', featuredImage: 'url1' },
      { slug: 'b', featuredImage: 'url1' },
      { slug: 'c', featuredImage: 'url2' },
      { slug: 'd', featuredImage: null },
      { slug: 'e', featuredImage: 'url1' },
    ]
    const snapshot = JSON.parse(JSON.stringify(posts))
    const out = resolveListCovers(posts)
    expect(out.map((p) => p.featuredImage)).toEqual(['url1', card('b'), 'url2', null, card('e')])
    expect(out.map((p) => p.slug)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(posts).toEqual(snapshot)
    expect(out[1]).not.toBe(posts[1])
  })

  it('leaves unique covers untouched', () => {
    const posts: P[] = [
      { slug: 'a', featuredImage: 'u1' },
      { slug: 'b', featuredImage: 'u2' },
    ]
    expect(resolveListCovers(posts).map((p) => p.featuredImage)).toEqual(['u1', 'u2'])
  })

  // Production covers reuse one Unsplash photo with a different &sig= value.
  it('treats the same image with different query strings as a duplicate', () => {
    const photo = 'https://images.unsplash.com/photo-1552664730-d307ca884978'
    const posts: P[] = [
      { slug: 'a', featuredImage: `${photo}?w=1200&h=630&fit=crop&q=80&sig=ezlp5i` },
      { slug: 'b', featuredImage: `${photo}?w=1200&h=630&fit=crop&q=80&sig=14g10si` },
      {
        slug: 'c',
        featuredImage: 'https://images.unsplash.com/photo-1504868584819-f8e8b4b6d7e3?w=1200',
      },
    ]
    const out = resolveListCovers(posts).map((p) => p.featuredImage)
    expect(out[0]).toBe(posts[0]?.featuredImage)
    expect(out[1]).toBe(card('b'))
    expect(out[2]).toBe(posts[2]?.featuredImage)
  })

  it('maps stored /api/og covers to the post card without marking a duplicate photo', () => {
    const posts: P[] = [
      { slug: 'a', featuredImage: 'https://images.unsplash.com/photo-1?w=1' },
      { slug: 'b', featuredImage: 'https://images.unsplash.com/photo-1?w=2' },
      { slug: 'c', featuredImage: '/api/og?title=C' },
      { slug: 'd', featuredImage: '/api/og?title=D' },
    ]
    expect(resolveListCovers(posts).map((p) => p.featuredImage)).toEqual([
      'https://images.unsplash.com/photo-1?w=1',
      card('b'),
      card('c'),
      card('d'),
    ])
  })
})

describe('CATEGORY_CHIP_CLASSES', () => {
  it('is a pill on the control scale with no legacy radius utility', () => {
    const tokens = CATEGORY_CHIP_CLASSES.split(/\s+/)
    expect(tokens).toContain('rounded-full')
    expect(
      tokens.filter((t) =>
        /^rounded(?:-(?:t|r|b|l|s|e|tl|tr|br|bl|ss|se|es|ee))?(?:-(?:sm|md|lg|xl|2xl|3xl))?$/.test(
          t
        )
      )
    ).toEqual([])
  })

  it('hugs its label wherever the parent stretches items (CardHeader grid)', () => {
    expect(CATEGORY_CHIP_CLASSES.split(/\s+/)).toContain('w-fit')
  })
})
