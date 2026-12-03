// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlogListPost } from '@/types/blog'

vi.mock('nuqs', async () => (await import('./_helpers')).nuqsModule())
vi.mock('next/image', async () => (await import('./_helpers')).nextImageModule())
vi.mock('../blog-tag-filter', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('BlogTagFilter')
)
vi.mock('@/components/blog/blog-featured-image', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('BlogFeaturedImage')
)

import { CATEGORY_CHIP_CLASSES } from '@/lib/blog-list'
import { paginationLinkClass } from '@/lib/blog-pagination'
import { BlogList } from '../blog-list'

const CHIP_CLASSES = `${CATEGORY_CHIP_CLASSES} mb-2`

function post(over: Partial<BlogListPost>): BlogListPost {
  return {
    id: 'p1',
    slug: 'p1',
    title: 'Post',
    excerpt: null,
    featuredImage: null,
    publishedAt: null,
    categoryName: null,
    tags: [],
    ...over,
  }
}

function renderList(posts: BlogListPost[]) {
  return render(
    <BlogList
      posts={posts}
      categoryNames={[]}
      categoryCounts={{}}
      total={posts.length}
      page={1}
      totalPages={1}
      query=""
      selectedCategory="all"
    />
  )
}

describe('BlogList cards', () => {
  beforeEach(() => cleanup())

  it('renders one chip span per card with the resolved label', () => {
    const { container } = renderList([
      post({ id: 'a', slug: 'a', categoryName: 'Analytics' }),
      post({ id: 'b', slug: 'b', tags: [{ id: 't', name: 'Forecasting' }] }),
      post({ id: 'c', slug: 'c' }),
    ])
    const cards = container.querySelectorAll('a[href^="/blog/"]')
    expect(cards).toHaveLength(3)
    const labels = Array.from(cards).map((card) => {
      const chips = card.querySelectorAll(`span[class="${CHIP_CLASSES}"]`)
      expect(chips).toHaveLength(1)
      return chips[0]?.textContent
    })
    expect(labels).toEqual(['Analytics', 'Forecasting', 'Revenue Operations'])
  })

  it('keeps the chip out of links and headings', () => {
    const { container } = renderList([post({ categoryName: 'Analytics' })])
    const card = container.querySelector('a[href^="/blog/"]')
    expect(card?.querySelectorAll('a')).toHaveLength(0)
    expect(card?.querySelectorAll('h2')).toHaveLength(1)
    expect(card?.querySelector('h2')?.querySelector('span[class*="uppercase"]')).toBeNull()
  })

  it('keeps the cover flush and pins the date to the card bottom (B-1, B-2)', () => {
    const { container } = renderList([
      post({ id: 'a', slug: 'a', featuredImage: '/x.jpg' }),
      post({ id: 'b', slug: 'b' }),
    ])
    const [withImage, withoutImage] = Array.from(
      container.querySelectorAll('[data-slot="card"]')
    ) as HTMLElement[]
    // The default card padding (py-6) put a band above the cover: only the image card drops it.
    expect(withImage?.className).toContain('pt-0')
    expect(withoutImage?.className).not.toContain('pt-0')
    for (const card of [withImage, withoutImage]) {
      const content = card?.querySelector('[data-slot="card-content"]')
      expect(content?.className).toContain('mt-auto')
      expect(content?.querySelector('time')).not.toBeNull()
    }
  })

  it('clamps titles at 3 lines', () => {
    const { container } = renderList([post({})])
    const h2 = container.querySelector('h2')
    expect(h2?.className).toContain('line-clamp-3')
    expect(h2?.className).not.toContain('line-clamp-2')
  })

  it('renders no tag badge row', () => {
    const { container } = renderList([
      post({
        categoryName: 'Analytics',
        tags: [
          { id: '1', name: 'Alpha' },
          { id: '2', name: 'Beta' },
          { id: '3', name: 'Gamma' },
        ],
      }),
    ])
    expect(container.textContent).not.toMatch(/Alpha|Beta|Gamma/)
  })

  // Card excerpts are resolveExcerpt output (blog/page.tsx), already plain text.
  it('renders the card excerpt as plain text, not markdown', () => {
    const excerpt = 'Track lead_source and deal_stage, keep *must* literal and leave ** alone.'
    const { container } = renderList([post({ excerpt })])
    const description = container.querySelector('[data-slot="card-description"]')
    expect(description?.textContent).toBe(excerpt)
    expect(description?.querySelectorAll('em, strong')).toHaveLength(0)
  })
})

// The e2e database holds fewer posts than BLOG_PAGE_SIZE, so the real nav never renders
// there; e2e/focus-states.spec.ts probes paginationLinkClass's strings instead. This ties
// every rendered pagination link to exactly those strings.
describe('BlogList pagination', () => {
  beforeEach(() => cleanup())

  it('renders every pagination link with paginationLinkClass for its kind', () => {
    const { container } = render(
      <BlogList
        posts={[post({})]}
        categoryNames={[]}
        categoryCounts={{}}
        total={72}
        page={2}
        totalPages={3}
        query=""
        selectedCategory="All"
      />
    )
    const nav = container.querySelector('nav[aria-label="Blog pages"]')
    expect(nav).not.toBeNull()
    const links = Array.from(nav?.querySelectorAll('a') ?? [])
    expect(links.map((a) => a.textContent?.trim())).toEqual(['Previous', '1', '2', '3', 'Next'])
    const kinds = links.map((a) =>
      a.getAttribute('rel')
        ? 'step'
        : a.getAttribute('aria-current') === 'page'
          ? 'current'
          : 'page'
    )
    expect(kinds).toEqual(['step', 'page', 'current', 'page', 'step'])
    links.forEach((a, i) => {
      expect(a.className, a.textContent ?? '').toBe(paginationLinkClass(kinds[i] as never))
    })
  })

  it('renders no pagination on a single page', () => {
    const { container } = renderList([post({})])
    expect(container.querySelector('nav[aria-label="Blog pages"]')).toBeNull()
  })
})
