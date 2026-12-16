// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlogPostData } from '@/types/api'

vi.mock('next/image', () => ({
  // biome-ignore lint/performance/noImgElement: test stub
  default: () => <img alt="" />,
}))
vi.mock('@/components/blog/blog-featured-image', () => ({ BlogFeaturedImage: () => null }))
const bodyMocks = vi.hoisted(() => ({
  body: vi.fn((_props: unknown) => null),
  parts: vi.fn(() => [] as unknown[]),
}))
vi.mock('server-only', () => ({}))
vi.mock('../blog-post-body', () => ({
  BlogPostBody: (props: unknown) => bodyMocks.body(props),
  sanitizedBodyParts: () => bodyMocks.parts(),
}))

import { CATEGORY_CHIP_CLASSES } from '@/lib/blog-list'
import { BlogPostLayout } from '../blog-post-layout'

function makePost(overrides: Partial<BlogPostData> = {}): BlogPostData {
  return {
    id: 'p1',
    slug: 'p1',
    title: 'A Post',
    content: 'word '.repeat(50),
    excerpt: 'Summary text',
    publishedAt: '2026-11-09T18:00:00Z',
    readingTime: 5,
    wordCount: 1000,
    viewCount: 0,
    category: { id: 'c1', name: 'Revenue Operations', slug: 'revenue-operations' },
    tags: [],
    ...overrides,
  } as unknown as BlogPostData
}

function tocParts(count: number) {
  const html = Array.from(
    { length: count },
    (_, i) => `<h2 id="user-content-s${i}">Section ${i}</h2><p>x</p>`
  ).join('')
  return [{ kind: 'html', mode: 'full', html }]
}

describe('BlogPostLayout table of contents', () => {
  afterEach(() => {
    cleanup()
    bodyMocks.body.mockClear()
    bodyMocks.parts.mockReset()
  })

  it('puts the card first in the aside and a closed disclosure before the body at 4 headings', () => {
    bodyMocks.parts.mockReturnValue(tocParts(4))
    const { container } = render(<BlogPostLayout post={makePost({ author: undefined })} />)
    const aside = container.querySelector('aside') as HTMLElement
    const first = aside.firstElementChild as HTMLElement
    expect(first.className).toContain('hidden lg:block')
    expect(first.querySelector('nav[aria-labelledby="post-toc-label"]')).not.toBeNull()
    expect(first.nextElementSibling?.textContent).toContain('Post details')
    const mobile = container.querySelector('div.lg\\:hidden.mb-10') as HTMLElement
    const details = mobile.querySelector('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    const hrefs = (el: Element) =>
      [...el.querySelectorAll('ol a')].map((a) => a.getAttribute('href'))
    expect(hrefs(details)).toEqual([
      '#user-content-s0',
      '#user-content-s1',
      '#user-content-s2',
      '#user-content-s3',
    ])
    expect(hrefs(first)).toEqual(hrefs(details))
    expect(mobile.parentElement?.className).toBe('mt-10')
    expect(bodyMocks.parts).toHaveBeenCalledTimes(1)
    expect(bodyMocks.body).toHaveBeenCalledWith(expect.objectContaining({ parts: tocParts(4) }))
  })

  it('renders neither list at 3 headings', () => {
    bodyMocks.parts.mockReturnValue(tocParts(3))
    const { container } = render(<BlogPostLayout post={makePost()} />)
    expect(container.textContent).not.toContain('On this page')
    expect(container.querySelector('details')).toBeNull()
    expect(container.querySelector('#post-toc-label')).toBeNull()
    expect(container.querySelector('aside')?.firstElementChild?.textContent).toContain(
      'Post details'
    )
  })
})

describe('BlogPostLayout', () => {
  afterEach(() => cleanup())
  beforeEach(() => bodyMocks.parts.mockReturnValue([]))

  it('shows the date and reading time once, with no sidebar duplicates', () => {
    const { container } = render(<BlogPostLayout post={makePost()} />)
    const text = container.textContent ?? ''
    expect(text.split('November 9, 2026').length - 1).toBe(1)
    expect(text.split('5 min').length - 1).toBe(1)
    expect(text).not.toContain('Published')
    expect(text).not.toContain('Reading time')
    expect(text).toContain('Word count')
  })

  it('says each fact once: title, category and author (B-3, B-4, B-5)', () => {
    const { container } = render(
      <BlogPostLayout
        post={makePost({
          title: 'A Post',
          featuredImage: '/x.jpg',
          featuredImageAlt: 'A post',
          author: { name: 'Richard Hudson', bio: 'Bio text', avatar: '/a.jpg' },
        } as Partial<BlogPostData>)}
      />
    )
    const text = container.textContent ?? ''
    // Title: H1 only. The image caption would be a second copy.
    expect(container.querySelectorAll('figcaption')).toHaveLength(0)
    expect(container.querySelectorAll('h1')).toHaveLength(1)
    // Category: the header chip only, no "Category" row in the details card.
    expect(text.split('Revenue Operations').length - 1).toBe(1)
    // Author: the byline names him once; the About card carries only the bio.
    expect(text.split('Richard Hudson').length - 1).toBeLessThanOrEqual(2)
    expect(text).toContain('Bio text')
    expect(container.querySelectorAll('aside img, aside [data-slot="avatar"]')).toHaveLength(0)
  })

  it('never shows a stored brand suffix in the h1', () => {
    const { container } = render(
      <BlogPostLayout post={makePost({ title: 'Pipeline Velocity | Richard Hudson' })} />
    )
    expect(container.querySelector('h1')?.textContent).toBe('Pipeline Velocity')
  })

  // v1.8 integration check: the title is read as markdown before it is compared with the alt.
  it('drops a caption that repeats a title with an escaped marker', () => {
    const { container } = render(
      <BlogPostLayout
        post={makePost({
          title: 'Use \\*literal\\* stars',
          featuredImage: '/x.jpg',
          featuredImageAlt: 'Use *literal* stars',
        })}
      />
    )
    expect(container.querySelector('h1')?.textContent).toBe('Use *literal* stars')
    expect(container.querySelectorAll('figcaption')).toHaveLength(0)
  })

  it('keeps a caption that adds information beyond the title', () => {
    const { container } = render(
      <BlogPostLayout
        post={makePost({ featuredImage: '/x.jpg', featuredImageAlt: 'Dashboard screenshot' })}
      />
    )
    expect(container.querySelector('figcaption')?.textContent).toBe('Dashboard screenshot')
  })

  it('does not dim the cover when there is no caption to carry (B-8)', () => {
    const { container } = render(
      <BlogPostLayout post={makePost({ featuredImage: '/x.jpg', featuredImageAlt: 'A post' })} />
    )
    expect(container.querySelector('figure .bg-black\\/20')).toBeNull()
  })

  it('uses the same category chip as the /blog cards', () => {
    const { container } = render(<BlogPostLayout post={makePost()} />)
    const chip = container.querySelector('a[href^="/blog/category/"]')
    expect(chip?.querySelector('span')).toBeNull()
    const classes = (chip?.className ?? '').split(/\s+/)
    for (const token of CATEGORY_CHIP_CLASSES.split(/\s+/)) expect(classes).toContain(token)
  })

  it('has no top padding on the article', () => {
    const { container } = render(<BlogPostLayout post={makePost()} />)
    const cls = container.querySelector('article')?.className ?? ''
    expect(cls).toContain('pb-10')
    expect(cls).toContain('lg:pb-14')
    expect(cls).not.toContain('py-10')
    expect(cls).not.toContain('lg:py-14')
  })

  it('keeps the details card with the reads count when nothing else is listed', () => {
    const { container } = render(
      <BlogPostLayout post={makePost({ wordCount: 0, content: '', category: undefined })} />
    )
    expect(container.textContent).toContain('Post details')
    expect(container.querySelectorAll('[data-post-reads]')).toHaveLength(1)
  })

  // The old Card was flex flex-col gap-6: label to content = gap-6 + mt-3 (24 + 12 = 36px).
  it('keeps the sidebar cards flex with gap-6 above the mt-3 content', () => {
    const { container } = render(
      <BlogPostLayout
        post={makePost({
          author: { name: 'Richard Hudson', bio: 'Bio text' },
        } as Partial<BlogPostData>)}
      />
    )
    const cards = [...container.querySelectorAll('aside [data-slot="card"]')]
    expect(cards).toHaveLength(2)
    for (const card of cards) {
      const classes = card.className.split(/\s+/)
      expect(classes).toEqual(expect.arrayContaining(['flex', 'flex-col', 'gap-6', 'p-6']))
      expect(card.children[1]?.className.split(/\s+/)).toContain('mt-3')
    }
  })

  it.each([
    [0, '0 reads'],
    [1, '1 read'],
    [1234, '1,234 reads'],
  ])('shows viewCount %i as one sidebar element "%s" and never "views"', (viewCount, label) => {
    const { container } = render(<BlogPostLayout post={makePost({ viewCount })} />)
    const reads = container.querySelectorAll('[data-post-reads]')
    expect(reads).toHaveLength(1)
    const [read] = Array.from(reads)
    expect(read?.textContent).toBe(label)
    const aside = container.querySelector('aside')
    expect(aside?.contains(read ?? null)).toBe(true)
    expect(aside?.textContent).toContain('Word count')
    expect(container.textContent).not.toContain('views')
    expect(container.querySelector('header')?.textContent ?? '').not.toMatch(/\d[\d,]* reads?$/)
  })

  // The lede is resolveExcerpt output, already plain text: a markdown pass can
  // only misread literal characters (snake_case, an author's escaped *must*).
  it('renders the lede as plain text, not markdown', () => {
    const excerpt = 'Track lead_source and deal_stage, keep *must* literal and leave ** alone.'
    const { container } = render(<BlogPostLayout post={makePost({ excerpt })} />)
    const lede = container.querySelector('[data-slot="post-lede"]')
    expect(lede?.tagName).toBe('P')
    expect(lede?.textContent).toBe(excerpt)
    expect(lede?.querySelectorAll('em, strong')).toHaveLength(0)
  })

  it('L1: the article column can shrink below its content (min-w-0)', () => {
    const { container } = render(<BlogPostLayout post={makePost()} />)
    const grid = container.querySelector('[class*="lg:grid-cols-[minmax(0,1fr)_280px]"]')
    expect(grid?.firstElementChild?.classList.contains('min-w-0')).toBe(true)
  })
})
