// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The real server render of /blog/[slug] (page, BlogPostLayout, BlogPostBody,
 * BlogPostArticle's server branch). Only the database read is mocked, so nothing
 * is written. Node environment: no `window`, so BlogPostArticle renders the parts
 * exactly as they are served on a hard load. Pins what the server render owns:
 * the table-scroll wrapper and focusable pre boxes are in the served HTML, and
 * nothing on the path loads jsdom (it failed to load on Vercel; see
 * src/lib/__tests__/no-server-jsdom.test.ts).
 */

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }))

vi.mock('jsdom', () => {
  throw new Error('the /blog/[slug] server render must not load jsdom')
})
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

const TABLE_WRAPPER =
  '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table>'

const BODIES = {
  MARKDOWN: [
    '## Kept heading',
    '| a | b |\n|---|---|\n| 1 | 2 |',
    '<pre>raw block</pre>',
    '```js\nconst a = 1\n```',
  ].join('\n\n'),
  HTML: '<h1>Body title</h1><table><tr><td>1</td></tr></table><pre>p</pre>',
} as const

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

async function served(contentType: keyof typeof BODIES): Promise<string> {
  mocks.findFirst.mockResolvedValue(row(BODIES[contentType], contentType))
  const tree = await BlogPostPage({ params: Promise.resolve({ slug: 'p1' }) })
  const html = renderToStaticMarkup(tree)
  const open = html.indexOf('<div class="blog-content')
  if (open === -1) throw new Error('rendered page has no .blog-content')
  return html.slice(open)
}

describe('the served /blog/[slug] HTML (server render, no jsdom)', () => {
  beforeEach(() => mocks.findFirst.mockReset())

  it('MARKDOWN: tables scroll in a focusable region, raw pre is focusable, fences are code blocks', async () => {
    const article = await served('MARKDOWN')
    expect(article).toContain('<h3>Kept heading</h3>')
    expect(article).toContain(TABLE_WRAPPER)
    expect(article).toContain('<pre tabindex="0">raw block</pre>')
    expect(article).toContain('<code class="language-js">const a = 1</code>')
    expect(article).toContain('aria-label="Copy code"')
  })

  it('HTML: h1 demoted, tables wrapped, pre focusable', async () => {
    const article = await served('HTML')
    expect(article).toContain('<h2>Body title</h2>')
    expect(article).not.toContain('<h1>Body title</h1>')
    expect(article).toContain(`${TABLE_WRAPPER}<tr><td>1</td></tr></table></div>`)
    expect(article).toContain('<pre tabindex="0">p</pre>')
  })
})
