// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ogPostUrl } from '@/lib/blog-cover-url'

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

  it('has no imports', () => {
    const src = readFileSync(join(process.cwd(), 'src/lib/blog-cover-url.ts'), 'utf8')
    expect(src).not.toMatch(/^\s*import\s/m)
  })
})
