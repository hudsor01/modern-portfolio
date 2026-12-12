// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { safeFeaturedImageUrl } from '../featured-image-url'

const CARD = 'https://richardwhudsonjr.com/api/og?post=s'

describe('safeFeaturedImageUrl', () => {
  it('returns a valid stored photo unchanged', () => {
    const url = 'https://images.unsplash.com/photo-1'
    expect(safeFeaturedImageUrl(url, { slug: 's' })).toEqual({ url, isFallback: false })
  })

  it.each([null, '', '//evil.com/x', '/api/og?title=X&category=Y', '/api/og?post=other'])(
    'falls back to the slug-keyed card for %j',
    (stored) => {
      expect(safeFeaturedImageUrl(stored, { slug: 's' })).toEqual({ url: CARD, isFallback: true })
    }
  )
})
