// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rows: vi.fn(), warn: vi.fn() }))

vi.mock('@/lib/db', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ orderBy: mocks.rows }) }) }) },
}))
vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({
    warn: mocks.warn,
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

import sitemap from '../sitemap'

const PHOTO = 'https://images.unsplash.com/photo-1552664730-d307ca884978?w=1200'
const row = (slug: string, featuredImage: string | null) => ({
  slug,
  title: slug,
  updatedAt: new Date('2026-01-02T00:00:00Z'),
  publishedAt: new Date('2026-01-01T00:00:00Z'),
  featuredImage,
})

describe('sitemap blog images', () => {
  beforeAll(() => vi.stubEnv('NEXT_PHASE', ''))
  afterAll(() => vi.unstubAllEnvs())

  it('lists photos, skips stored /api/og covers silently, and warns on real bad values', async () => {
    mocks.rows.mockResolvedValue([
      row('photo-post', PHOTO),
      row('og-post', '/api/og?title=X'),
      row('bad-post', '//evil.com/x'),
    ])
    const entries = await sitemap()
    const byUrl = (slug: string) => entries.find((e) => e.url.endsWith(`/blog/${slug}`))

    expect(byUrl('photo-post')?.images).toEqual([PHOTO])
    expect(byUrl('og-post')?.images).toBeUndefined()
    expect(byUrl('bad-post')?.images).toBeUndefined()

    const rejects = mocks.warn.mock.calls.filter(([m]) => String(m).includes('re-validation'))
    expect(rejects).toHaveLength(1)
    const payload = rejects[0]?.[1] as { rejected: { slug: string }[] }
    expect(payload.rejected.map((r) => r.slug)).toEqual(['bad-post'])
  })
})
