// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { coverForPost, ogPostUrl } from '@/lib/blog-cover-url'

describe('ogPostUrl', () => {
  it('builds the post card URL', () => {
    expect(ogPostUrl('a-b')).toBe('/api/og?post=a-b')
  })

  it('adds the card variant', () => {
    expect(ogPostUrl('a-b', 'card')).toBe('/api/og?post=a-b&variant=card')
  })

  it('encodes the slug', () => {
    expect(ogPostUrl('a&b=c')).toBe('/api/og?post=a%26b%3Dc')
  })

  it('maps any stored /api/og cover to the post card with the surface variant', () => {
    expect(coverForPost('/api/og?title=X&category=Y', 'my-post', 'card')).toBe(
      '/api/og?post=my-post&variant=card'
    )
    expect(coverForPost('/api/og?post=other&variant=card', 'my-post')).toBe('/api/og?post=my-post')
  })

  it('keeps photos unchanged', () => {
    const photo = 'https://images.unsplash.com/photo-1?w=1'
    expect(coverForPost(photo, 'my-post', 'card')).toBe(photo)
  })

  it('has no imports', () => {
    const src = readFileSync(join(process.cwd(), 'src/lib/blog-cover-url.ts'), 'utf8')
    expect(src).not.toMatch(/^\s*import\s/m)
  })
})
