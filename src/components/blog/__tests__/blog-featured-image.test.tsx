// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/image', () => ({
  default: ({ src, onError }: { src: string; onError?: () => void }) => (
    // biome-ignore lint/performance/noImgElement: test stub
    <img alt="" src={src} onError={onError} />
  ),
}))

import { BlogFeaturedImage } from '../blog-featured-image'

const srcOf = (container: HTMLElement) =>
  (container.querySelector('img') as HTMLImageElement).getAttribute('src') ?? ''

describe('BlogFeaturedImage', () => {
  afterEach(() => cleanup())

  it('falls back to the slug-keyed card cover when asked', () => {
    const { container } = render(
      <BlogFeaturedImage src="/gone.jpg" alt="a" postSlug="s" fallbackVariant="card" fill />
    )
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(srcOf(container)).toBe('/api/og?post=s&variant=card')
  })

  it('keeps the default share card without a variant', () => {
    const { container } = render(<BlogFeaturedImage src="/gone.jpg" alt="a" postSlug="s" fill />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(srcOf(container)).toBe('/api/og?post=s')
  })

  it('renders a stored legacy generated cover as the post card with the variant', () => {
    const { container } = render(
      <BlogFeaturedImage
        src="/api/og?title=Old&category=C"
        alt="a"
        postSlug="s"
        fallbackVariant="card"
        fill
      />
    )
    const src = srcOf(container)
    expect(src).toBe('/api/og?post=s&variant=card')
    expect(container.innerHTML).not.toMatch(/title=|category=/)
  })

  it('leaves a photo src untouched', () => {
    const { container } = render(
      <BlogFeaturedImage src="https://images.unsplash.com/x.jpg" alt="a" postSlug="s" fill />
    )
    expect(srcOf(container)).toContain('images.unsplash.com')
  })
})
