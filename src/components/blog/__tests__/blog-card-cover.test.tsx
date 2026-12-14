// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

vi.mock('@/components/blog/blog-featured-image', () => ({
  BlogFeaturedImage: () => null,
}))

import { BlogFeaturedImage } from '@/components/blog/blog-featured-image'
import { BlogCardCover } from '../blog-card-cover'

const POST = { slug: 's', title: 'A title', featuredImage: 'https://images.unsplash.com/photo-1' }

function imageProps(index: number) {
  const wrapper = BlogCardCover({ post: POST, index }) as ReactElement<{ children: ReactElement }>
  const image = wrapper.props.children as ReactElement<Record<string, unknown>>
  expect(image.type).toBe(BlogFeaturedImage)
  return image.props
}

describe('BlogCardCover', () => {
  // The title link that follows names the card once (WCAG H67); the cover is decorative.
  it('is decorative: empty alt, never the title', () => {
    const props = imageProps(0)
    expect(props.alt).toBe('')
    expect(props.src).toBe(POST.featuredImage)
    expect(props.postSlug).toBe('s')
    expect(props.fallbackVariant).toBe('card')
  })

  it('loads the first row eagerly and the rest lazily', () => {
    expect(imageProps(2).loading).toBe('eager')
    expect(imageProps(3).loading).toBe('lazy')
  })
})
