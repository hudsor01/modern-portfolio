// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ogPostUrl } from '@/lib/blog-cover-url'
import { CATEGORY_CHIP_CLASSES } from '@/lib/blog-list'

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }))

vi.mock('@/lib/db', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).dbQueryModule('categories', {
    findFirst: mocks.findFirst,
  })
)
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('next/navigation', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).notFoundModule()
)
vi.mock('@/lib/logger', async () =>
  (await import('@/lib/__tests__/_shared/api-mocks')).contextLoggerModule()
)
vi.mock('@/components/layout/navbar', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('Navbar')
)
vi.mock('@/components/blog/blog-featured-image', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('BlogFeaturedImage')
)
vi.mock('@/components/seo/blog-json-ld', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('BlogCategoryJsonLd')
)
vi.mock('@/components/seo/json-ld/breadcrumb-json-ld', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('BreadcrumbListJsonLd')
)

import BlogCategoryPage from '../page'
import { BlogFeaturedImage } from '@/components/blog/blog-featured-image'
import { BlogCardCover } from '@/components/blog/blog-card-cover'
import { CardLink, STRETCHED_CARD } from '@/components/ui/card-link'

const NORMAL_EXCERPT =
  'A normal excerpt that describes the post well and is long enough to be kept as stored.'

const BOILERPLATE =
  'I spent six years in the Texas Army National Guard learning leadership and discipline.'
const PARAGRAPH =
  'Forecast accuracy collapses when pipeline stages are defined by sellers instead of buyers.'
const COVER = 'https://images.unsplash.com/photo-1'

function post(n: number, excerpt: string) {
  return {
    id: `p${n}`,
    slug: `p${n}`,
    title: `Post ${n}`,
    excerpt,
    contentHead: `# H\n\n${PARAGRAPH}\n`,
    featuredImage: COVER,
    publishedAt: new Date('2026-06-01T00:00:00Z'),
    tags: [{ tag: { id: 't1', name: 'Forecasting' } }],
  }
}

const markupOf = (node: ReactNode) => renderToStaticMarkup(<>{node}</>)
const textOf = (node: ReactNode) => markupOf(node).replace(/<[^>]+>/g, '')

function walk(node: ReactNode, visit: (el: ReactElement<Record<string, unknown>>) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const n of node) walk(n, visit)
    return
  }
  const el = node as ReactElement<Record<string, unknown>>
  visit(el)
  walk(el.props?.children as ReactNode, visit)
}

describe('category page cards', () => {
  beforeEach(() => mocks.findFirst.mockReset())

  it('resolves excerpts, de-dups covers, shows one chip and 3-line titles', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'c1',
      name: 'Revenue Operations',
      slug: 'revenue-operations',
      description: null,
      postCount: 2,
      posts: [post(1, NORMAL_EXCERPT), post(2, BOILERPLATE)],
    })
    const call = mocks.findFirst.mock.calls
    const tree = await BlogCategoryPage({
      params: Promise.resolve({ slug: 'revenue-operations' }),
    })
    expect(call.length).toBe(1)
    const withPosts = ((call[0] as unknown[])[0] as { with: { posts: { extras?: unknown } } }).with
      .posts
    expect(withPosts.extras).toHaveProperty('contentHead')

    const images: string[] = []
    const variants: unknown[] = []
    const chipClasses: string[] = []
    const chips: string[] = []
    const descriptions: string[] = []
    const titleClasses: string[] = []
    let hasBadge = false
    const coverAlts: unknown[] = []
    const cardClasses: string[] = []
    const cardLinks: Array<Record<string, unknown>> = []
    const visit = (el: Parameters<Parameters<typeof walk>[1]>[0]) => {
      // The card cover is a plain wrapper: expand it so its BlogFeaturedImage is seen.
      if (el.type === BlogCardCover)
        walk(BlogCardCover(el.props as Parameters<typeof BlogCardCover>[0]), visit)
      if (el.type === BlogFeaturedImage) {
        images.push(String(el.props.src))
        variants.push(el.props.fallbackVariant)
        coverAlts.push(el.props.alt)
      }
      if (typeof el.type === 'function' && el.type.name === 'Card')
        cardClasses.push(String(el.props.className ?? ''))
      if (el.type === CardLink) cardLinks.push(el.props)
      const cls = String(el.props.className ?? '')
      if (el.type === 'span' && cls.includes('bg-primary/8')) {
        chips.push(String(el.props.children))
        chipClasses.push(cls)
      }
      if (typeof el.type === 'function' && el.type.name === 'CardTitle') titleClasses.push(cls)
      if (typeof el.type === 'function' && el.type.name === 'CardDescription')
        descriptions.push(String(el.props.children))
      if (typeof el.type === 'function' && el.type.name === 'Badge') hasBadge = true
    }
    walk(tree, visit)
    expect(images).toEqual([COVER, ogPostUrl('p2', 'card')])
    expect(chips).toEqual(['Revenue Operations', 'Revenue Operations'])
    // Same 16:10 card cover and chip look as the /blog cards.
    expect(variants).toEqual(['card', 'card'])
    expect(chipClasses.every((c) => c.startsWith(CATEGORY_CHIP_CLASSES))).toBe(true)
    expect(descriptions[0]).toBe(NORMAL_EXCERPT)
    expect(descriptions[1]).toContain('Forecast accuracy collapses')
    expect(descriptions[1]).not.toContain('National Guard')
    expect(titleClasses.every((c) => c.includes('line-clamp-3'))).toBe(true)
    expect(hasBadge).toBe(false)
    // Phase 47: the cover is decorative; one CardLink per card names it by the title.
    expect(coverAlts).toEqual(['', ''])
    expect(cardLinks.map((l) => l.href)).toEqual(['/blog/p1', '/blog/p2'])
    for (const l of cardLinks) {
      expect(l['data-track']).toBe('Post Click')
      expect(l['data-track-location']).toBe('blog-category')
      expect(l['aria-label']).toBeUndefined()
    }
    expect(cardLinks.map((l) => textOf(l.children as ReactNode))).toEqual(['Post 1', 'Post 2'])
    expect(cardClasses).toHaveLength(2)
    for (const c of cardClasses)
      for (const token of STRETCHED_CARD.split(/\s+/)) expect(c.split(/\s+/)).toContain(token)
  })
})

describe('category page metadata', () => {
  beforeEach(() => mocks.findFirst.mockReset())

  it('adds the article count to the description and ships a share image', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'c1',
      name: 'Revenue Operations',
      slug: 'revenue-operations',
      description: 'Strategies for revenue processes.',
      postCount: 99,
      posts: [post(1, 'a'), post(2, 'b')],
    })
    const { generateMetadata } = await import('../page')
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'revenue-operations' }) })
    expect(meta.description).toBe('Strategies for revenue processes. 2 articles by Richard Hudson.')
    const og = meta.openGraph?.images as Array<{ url: string }>
    expect(og[0]?.url).toMatch(/\/api\/og\?page=blog$/)
    expect(meta.twitter?.images).toEqual([og[0]?.url])
  })

  const metaForName = async (name: string) => {
    mocks.findFirst.mockResolvedValue({
      id: 'c1',
      name,
      slug: 'c',
      description: null,
      postCount: 0,
      posts: [],
    })
    const { generateMetadata } = await import('../page')
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'c' }) })
    return {
      title: meta.title,
      og: meta.openGraph?.title,
      tw: (meta.twitter as { title?: string } | null | undefined)?.title,
    }
  }

  it('brands a category title that fits with the brand', async () => {
    const m = await metaForName('Revenue Operations')
    expect(m.title).toBe('Revenue Operations: Articles')
    expect(m.og).toBe('Revenue Operations: Articles | Richard Hudson')
    expect(m.tw).toBe(m.og)
  })

  it('renders a title that fits only without the brand in full, unbranded', async () => {
    const name = 'Revenue Operations and Sales Technology'
    const m = await metaForName(name)
    expect(m.title).toEqual({ absolute: `${name}: Articles` })
    expect(m.og).toBe(`${name}: Articles`)
    expect(m.tw).toBe(m.og)
  })

  it('budgets a 60-char category name to a whole-word branded title within 60', async () => {
    const name = 'Revenue Operations Sales Technology and Marketing Attribution'.slice(0, 60)
    expect(name).toHaveLength(60)
    const m = await metaForName(name)
    expect(typeof m.title).toBe('string')
    const full = `${m.title as string} | Richard Hudson`
    expect(full.length).toBeLessThanOrEqual(60)
    expect(m.og).toBe(full)
    expect(m.tw).toBe(full)
    expect(`${name} `.startsWith(`${m.title as string} `)).toBe(true)
  })

  it('shows a post title without a stored brand suffix on its card', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'c1',
      name: 'Revenue Operations',
      slug: 'revenue-operations',
      description: null,
      postCount: 1,
      posts: [{ ...post(1, 'a'), title: 'Pipeline Velocity | Richard Hudson' }],
    })
    const tree = await BlogCategoryPage({ params: Promise.resolve({ slug: 'revenue-operations' }) })
    const titles: string[] = []
    walk(tree, (el) => {
      if (el.type === CardLink) titles.push(textOf(el.props.children as ReactNode))
    })
    expect(titles).toEqual(['Pipeline Velocity'])
  })

  it('renders inline markdown in a card title with no literal markers', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'c1',
      name: 'Revenue Operations',
      slug: 'revenue-operations',
      description: null,
      postCount: 1,
      posts: [{ ...post(1, 'a'), title: '**Bold** move' }],
    })
    const tree = await BlogCategoryPage({ params: Promise.resolve({ slug: 'revenue-operations' }) })
    const html: string[] = []
    walk(tree, (el) => {
      if (el.type === CardLink) html.push(markupOf(el.props.children as ReactNode))
    })
    expect(html).toHaveLength(1)
    expect(html[0]).toContain('<strong class="text-foreground">Bold</strong>')
    expect(html[0]).not.toContain('*')
  })
})
