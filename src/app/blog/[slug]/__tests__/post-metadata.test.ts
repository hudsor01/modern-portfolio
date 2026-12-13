// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), findMany: vi.fn() }))

vi.mock('@/lib/db', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).dbQueryModule('blogPosts', {
    findFirst: mocks.findFirst,
    findMany: mocks.findMany,
  })
)
vi.mock('next/navigation', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).notFoundModule()
)
vi.mock('@/lib/logger', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).contextLoggerModule()
)
vi.mock('@/components/layout/navbar', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('Navbar')
)
vi.mock('@/components/blog/related-posts', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('RelatedPosts')
)
vi.mock('@/components/seo/blog-json-ld', () => ({ BlogPostJsonLd: vi.fn(() => null) }))
vi.mock('@/components/seo/json-ld/breadcrumb-json-ld', () => ({
  BreadcrumbListJsonLd: vi.fn(() => null),
}))
vi.mock('../../_components/blog-post-layout', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('BlogPostLayout')
)

import { isValidElement, type ReactNode } from 'react'
import { NextRequest } from 'next/server'
import { GET as rssGET } from '@/app/api/blog/rss/route'
import { BlogPostJsonLd } from '@/components/seo/blog-json-ld'
import { BreadcrumbListJsonLd } from '@/components/seo/json-ld/breadcrumb-json-ld'
import { ogImageUrl } from '@/lib/absolute-url'
import { baseMetadata } from '@/app/shared-metadata'
import {
  CONTENT_HEAD_CHARS,
  LEDE_MAX,
  resolveExcerpt,
  resolveMetaDescription,
} from '@/lib/blog-excerpt'
import type { BlogPostData } from '@/types/api'
import BlogPostPage, { generateMetadata } from '../page'

const META_FALLBACK =
  'A meta fallback description for the post that is long enough to count as a stored meta.'

const LEGACY_META_TITLE = 'Forecast Accuracy Starts With Data Hygiene: Stage mapping an'
const FULL_TITLE = 'Forecast Accuracy Starts With Data Hygiene: Stage mapping and duplicate rules'

function row(metaTitle: string | null, title: string) {
  return {
    id: 'p1',
    slug: 'forecast',
    title,
    content: '# Heading\n\nForecast accuracy collapses when stages are seller-defined.',
    excerpt: 'A perfectly good summary of the post.',
    status: 'PUBLISHED',
    deletedAt: null,
    metaDescription: null,
    metaTitle,
    contentType: 'MARKDOWN',
    author: null,
    category: null,
    tags: [],
    keywords: [],
    featuredImage: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    publishedAt: new Date('2026-01-01T00:00:00Z'),
  }
}

async function metaFor(metaTitle: string | null, title: string) {
  mocks.findFirst.mockResolvedValue(row(metaTitle, title))
  const meta = await generateMetadata({ params: Promise.resolve({ slug: 'forecast' }) })
  return {
    title: meta.title,
    og: meta.openGraph?.title,
    tw: (meta.twitter as { title?: string } | null | undefined)?.title,
  }
}

describe('post metadata title normalization', () => {
  beforeEach(() => mocks.findFirst.mockReset())

  it('renders the legacy 60-char metaTitle whole-word on title, og and twitter', async () => {
    const m = await metaFor(LEGACY_META_TITLE, FULL_TITLE)
    expect(m.title).toBe('Forecast Accuracy Starts With Data Hygiene')
    expect(m.og).toBe('Forecast Accuracy Starts With Data Hygiene | Richard Hudson')
    expect(m.tw).toBe('Forecast Accuracy Starts With Data Hygiene | Richard Hudson')
  })

  it('renders a title that fits only without the brand in full, unbranded, on all three', async () => {
    const mdf = 'Running an MDF Program Finance Can Actually Trust'
    // Production stores metaTitle equal to the title; a missing one behaves the same.
    for (const meta of [mdf, null]) {
      const m = await metaFor(meta, mdf)
      expect(m.title).toEqual({ absolute: mdf })
      expect(m.og).toBe(mdf)
      expect(m.tw).toBe(mdf)
    }
  })

  it('falls back to "Blog" when the stored title is only the brand', async () => {
    const m = await metaFor(null, '| Richard Hudson')
    expect(m.title).toBe('Blog')
    expect(m.og).toBe('Blog | Richard Hudson')
  })

  it('keeps a compliant stored metaTitle and brands the same value for og/twitter', async () => {
    const m = await metaFor('Salesloft Cadences That Get Replies', FULL_TITLE)
    expect(m.title).toBe('Salesloft Cadences That Get Replies')
    expect(m.og).toBe('Salesloft Cadences That Get Replies | Richard Hudson')
    expect(m.tw).toBe(m.og)
  })
})

/** Props of the first element of `type` in a rendered tree. */
function propsOf<P>(node: ReactNode, type: unknown): P | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = propsOf<P>(child, type)
      if (found) return found
    }
    return undefined
  }
  if (!isValidElement(node)) return undefined
  const props = node.props as P & { children?: ReactNode }
  if (node.type === type) return props
  return propsOf<P>(props.children, type)
}

/** The `post` prop the rendered page hands BlogPostJsonLd: what the page shows as its lede. */
const jsonLdPost = (node: ReactNode) => propsOf<{ post: BlogPostData }>(node, BlogPostJsonLd)?.post

// The page holds the full row and RSS reads only left(content, 4000); both must
// resolve the lede through resolvePostLede over the same CONTENT_HEAD_CHARS
// prefix. If either went back to the full body (or another resolver), this
// fails: the fixture's first real paragraph sits past the prefix.
describe('post lede matches the RSS description', () => {
  beforeEach(() => {
    mocks.findFirst.mockReset()
    mocks.findMany.mockReset()
  })

  it('agrees for a post whose first paragraph is past CONTENT_HEAD_CHARS', async () => {
    const para =
      'Forecast accuracy depends on clean pipeline stages and honest close dates across every region of the business.'
    const body = `${'😀 filler words\n\n'.repeat(300)}${para}\n\nMore text.`
    expect(Array.from(body.slice(0, body.indexOf(para))).length).toBeGreaterThan(CONTENT_HEAD_CHARS)
    // A full-body read would pick the paragraph, so the fixture exercises the prefix.
    expect(resolveExcerpt({ excerpt: null, content: body }, { maxLength: LEDE_MAX })).toContain(
      'Forecast accuracy'
    )

    const stored = {
      ...row(null, FULL_TITLE),
      content: body,
      excerpt: null,
      metaDescription: META_FALLBACK,
    }
    mocks.findFirst.mockResolvedValue(stored)
    const page = await BlogPostPage({ params: Promise.resolve({ slug: 'forecast' }) })
    const pageLede = jsonLdPost(page)?.excerpt

    // What Postgres left(content, 4000) returns: code points, not UTF-16 units.
    const contentHead = Array.from(body).slice(0, CONTENT_HEAD_CHARS).join('')
    mocks.findMany.mockResolvedValue([
      {
        title: stored.title,
        slug: stored.slug,
        excerpt: stored.excerpt,
        metaDescription: stored.metaDescription,
        publishedAt: stored.publishedAt,
        createdAt: stored.createdAt,
        author: null,
        category: null,
        contentHead,
      },
    ])
    const res = await rssGET(new NextRequest('http://localhost:3000/api/blog/rss?format=json'))
    const feed = (await res.json()) as { data: { posts: { description: string }[] } }

    expect(pageLede).toBe(META_FALLBACK)
    expect(feed.data.posts[0]?.description).toBe(pageLede)
  })
})

describe('stored fragments never reach metadata (D-08)', () => {
  it('derives description, og and twitter from the body, not a 22-character excerpt', async () => {
    mocks.findFirst.mockResolvedValue({
      ...row(null, FULL_TITLE),
      excerpt: 'A clean short excerpt.',
      metaDescription: 'Short meta',
    })
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'forecast' }) })
    const expected = resolveMetaDescription({
      metaDescription: null,
      excerpt: null,
      content: row(null, FULL_TITLE).content,
    })
    expect(expected).not.toBe('')
    expect(meta.description).toBe(expected)
    expect(meta.openGraph?.description).toBe(expected)
    expect((meta.twitter as { description?: string } | null | undefined)?.description).toBe(
      expected
    )
    expect(`${meta.description}${meta.openGraph?.description}`).not.toContain(
      'A clean short excerpt.'
    )
  })
})

describe('last-resort description (IN-04)', () => {
  beforeEach(() => mocks.findFirst.mockReset())

  it('uses the site-wide description when neither stored text nor the body yields one', async () => {
    mocks.findFirst.mockResolvedValue({
      ...row(null, FULL_TITLE),
      // A real but short excerpt and meta (under the floor), and a body with no
      // prose paragraph: a table, then a code fence.
      excerpt: 'A clean short excerpt.',
      metaDescription: 'Short meta',
      content: '| Stage | Rate |\n|---|---|\n| SQL | 42% |\n\n```\ncode only\n```',
    })
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'forecast' }) })
    const site = baseMetadata.description
    expect(typeof site).toBe('string')
    expect(meta.description).toBe(site)
    expect(meta.openGraph?.description).toBe(site)
    expect((meta.twitter as { description?: string } | null | undefined)?.description).toBe(site)
  })
})

describe('stored brand suffix on full-title surfaces', () => {
  beforeEach(() => mocks.findFirst.mockReset())

  it('keys the OG card by slug, drops the suffix from its alt and the breadcrumb', async () => {
    mocks.findFirst.mockResolvedValue(row(null, 'Pipeline Velocity Explained | Richard Hudson'))
    const params = Promise.resolve({ slug: 'forecast' })
    const meta = await generateMetadata({ params })
    const image = ((meta.openGraph?.images ?? []) as { url: string; alt: string }[])[0]
    expect(image?.url).toBe(ogImageUrl({ post: 'forecast' }))
    expect(image?.url).not.toMatch(/title=|category=/)
    const twitter = meta.twitter as { images?: string[] } | null | undefined
    expect(twitter?.images?.[0]).toBe(ogImageUrl({ post: 'forecast' }))
    expect(image?.alt).toBe('Pipeline Velocity Explained')

    const page = await BlogPostPage({ params })
    const crumbs = propsOf<{ items: { name: string }[] }>(page, BreadcrumbListJsonLd)?.items
    expect(crumbs?.at(-1)?.name).toBe('Pipeline Velocity Explained')
  })
})
