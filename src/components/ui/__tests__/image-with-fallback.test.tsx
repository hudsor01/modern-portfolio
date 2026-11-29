import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { OG_CARD_BACKGROUND } from '@/lib/og-card'
import { ImageWithFallback } from '../image-with-fallback'

// The letterbox must match the card ground the /api/og route paints.
const ogGroundRgb = (() => {
  const n = Number.parseInt(OG_CARD_BACKGROUND.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
})()

describe('ImageWithFallback', () => {
  it('serves /api/og srcs directly, not through /_next/image', () => {
    const { container } = render(
      <ImageWithFallback
        src="/api/og?title=A&category=B"
        fallbackSrc="/api/og?title=A"
        alt=""
        width={640}
        height={336}
      />
    )
    const src = container.querySelector('img')?.getAttribute('src') ?? ''
    expect(src).not.toContain('/_next/image')
    expect(src).toContain('/api/og?title=A')
  })

  it('letterboxes /api/og cards instead of cropping their text', () => {
    const { container } = render(
      <ImageWithFallback
        src="/api/og?title=A&category=B"
        fallbackSrc="/api/og?title=A"
        alt=""
        fill
        className="object-cover"
      />
    )
    const img = container.querySelector('img') as HTMLImageElement
    expect(img.style.objectFit).toBe('contain')
    expect(img.style.objectPosition).toBe('left center')
    expect(img.style.backgroundColor).toBe(ogGroundRgb)
  })

  it('leaves ordinary photos to the caller (cropped by object-cover)', () => {
    const { container } = render(
      <ImageWithFallback
        src="https://images.unsplash.com/photo-1"
        fallbackSrc="/api/og?title=A"
        alt=""
        fill
        className="object-cover"
      />
    )
    const photo = container.querySelector('img') as HTMLImageElement
    expect(photo.style.objectFit).toBe('')
    expect(photo.style.objectPosition).toBe('')
    expect(photo.className).not.toContain('object-left')
  })

  it('still optimizes ordinary remote srcs', () => {
    const { container } = render(
      <ImageWithFallback
        src="https://images.unsplash.com/photo-1"
        fallbackSrc="/api/og?title=A"
        alt=""
        width={640}
        height={336}
      />
    )
    expect(container.querySelector('img')?.getAttribute('src')).toContain('/_next/image')
  })
})

describe('ImageWithFallback object position (IN-02)', () => {
  it('anchors a generated cover left even after a photo fails and the cover is the fallback', () => {
    const { container } = render(
      <ImageWithFallback
        src="https://images.unsplash.com/photo-1"
        fallbackSrc="/api/og?title=A&variant=card"
        alt=""
        fill
        className="object-cover"
      />
    )
    const img = container.querySelector('img') as HTMLImageElement
    expect(img.style.objectPosition).toBe('')
    fireEvent.error(img)
    expect((container.querySelector('img') as HTMLImageElement).style.objectPosition).toBe(
      'left center'
    )
  })
})
