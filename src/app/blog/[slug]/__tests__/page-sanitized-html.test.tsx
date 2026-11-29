// @vitest-environment node
import { JSDOM } from 'jsdom'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { activeContent, PAYLOADS } from '@/lib/__tests__/blog-active-content'

/**
 * The real server render of /blog/[slug] (page, BlogPostLayout, BlogPostBody with
 * the jsdom server purifier, BlogPostArticle's server branch) for a stored body
 * full of payloads. Only the database read is mocked, so nothing is written. Node
 * environment: no `window`, so BlogPostArticle renders the server-sanitized parts
 * exactly as they are served on a hard load.
 */

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: { query: { blogPosts: { findFirst: mocks.findFirst } } } }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}))
vi.mock('@/components/layout/navbar', () => ({ Navbar: () => null }))
vi.mock('@/components/blog/related-posts', () => ({ RelatedPosts: () => null }))

import BlogPostPage from '../page'

const MARKERS = {
  heading: 'Kept heading',
  link: '<a href="https://example.com/kept" target="_blank" rel="noopener noreferrer">kept link</a>',
  table: '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table>',
}

function row(content: string, contentType: 'MARKDOWN' | 'HTML') {
  return {
    id: 'p1',
    slug: 'p1',
    title: 'A Post',
    content,
    excerpt: 'A perfectly good summary of the post for the lede.',
    status: 'PUBLISHED',
    deletedAt: null,
    metaDescription: null,
    metaTitle: null,
    contentType,
    author: null,
    category: null,
    tags: [],
    keywords: [],
    featuredImage: null,
    viewCount: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    publishedAt: new Date('2026-01-01T00:00:00Z'),
  }
}

const payloads = Object.values(PAYLOADS)
const BODIES = {
  MARKDOWN: [
    `## ${MARKERS.heading}`,
    'Intro with a [kept link](https://example.com/kept).',
    '| a | b |\n|---|---|\n| 1 | 2 |',
    ...payloads,
    '```js\nalert(1)\n```',
    ...payloads,
  ].join('\n\n'),
  HTML: [
    `<h2>${MARKERS.heading}</h2>`,
    `<p>Intro with a ${MARKERS.link}.</p>`,
    '<table><tr><td>1</td></tr></table>',
    ...payloads,
  ].join(''),
}

interface Served {
  /** `.blog-content` innerHTML. */
  article: string
  /** innerHTML of each stored-HTML part div (not the React-rendered code blocks). */
  parts: string[]
}

async function served(contentType: keyof typeof BODIES): Promise<Served> {
  mocks.findFirst.mockResolvedValue(row(BODIES[contentType], contentType))
  const tree = await BlogPostPage({ params: Promise.resolve({ slug: 'p1' }) })
  const html = renderToStaticMarkup(tree)
  const content = new JSDOM(html).window.document.querySelector('.blog-content')
  if (!content) throw new Error('rendered page has no .blog-content')
  // BlogPostArticle draws each HTML part as a bare <div>; a CodeBlock is a classed <div>.
  const parts = Array.from(content.children)
    .filter((el) => el.localName === 'div' && !el.hasAttribute('class'))
    .map((el) => el.innerHTML)
  return { article: content.innerHTML, parts }
}

const parse = (doc: string) => new JSDOM(doc).window.document

describe('the served /blog/[slug] HTML is sanitized on the server', () => {
  beforeEach(() => mocks.findFirst.mockReset())

  for (const contentType of ['MARKDOWN', 'HTML'] as const) {
    it(`${contentType}: no payload reaches .blog-content, and real content does`, async () => {
      const { article, parts } = await served(contentType)
      expect(parts.length).toBeGreaterThan(0)
      for (const part of parts) expect(activeContent(part, parse), part).toEqual([])
      expect(article).toContain(MARKERS.heading)
      expect(article).toContain(MARKERS.link)
      expect(article).toContain(MARKERS.table)
    })
  }

  it('the checker sees the payloads in the unsanitized body (non-vacuous)', () => {
    for (const body of Object.values(BODIES)) {
      expect(activeContent(body, parse).length).toBeGreaterThan(10)
    }
  })

  it('MARKDOWN: the fenced code stays a copyable code block, as text', async () => {
    const { article, parts } = await served('MARKDOWN')
    expect(parts.length).toBeGreaterThanOrEqual(2)
    expect(article).toContain('<code class="language-js">alert(1)</code>')
    expect(article).toContain('aria-label="Copy code"')
  })
})
