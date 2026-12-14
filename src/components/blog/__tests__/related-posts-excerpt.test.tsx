// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const mocks = vi.hoisted(() => ({ rows: vi.fn(), errorMock: vi.fn() }))

vi.mock('@/lib/related-posts-query', () => ({ getRelatedPostRows: mocks.rows }))
vi.mock('@/lib/logger', () => {
  const log = { error: mocks.errorMock, warn: vi.fn(), info: vi.fn(), debug: vi.fn() }
  return { logger: log, createContextLogger: () => log }
})

import { STRETCHED_CARD } from '@/components/ui/card-link'
import { RelatedPosts } from '../related-posts'

const NORMAL_EXCERPT =
  'A normal excerpt that describes the post well and is long enough to be kept as stored.'

const BOILERPLATE =
  'I spent six years in the Texas Army National Guard learning leadership and discipline.'
const PARAGRAPH =
  'Forecast accuracy collapses when pipeline stages are defined by sellers instead of buyers.'

function row(slug: string, excerpt: string) {
  return {
    slug,
    title: slug,
    excerpt,
    contentHead: `# H\n\n${PARAGRAPH}\n`,
  }
}

const PROPS = { currentId: 'x', categoryId: 'c1', tagIds: ['t1'] }

function texts(node: ReactNode, out: string[] = []): string[] {
  if (typeof node === 'string') out.push(node)
  else if (Array.isArray(node)) for (const n of node) texts(n, out)
  else if (node && typeof node === 'object')
    texts((node as ReactElement<{ children?: ReactNode }>).props?.children, out)
  return out
}

describe('RelatedPosts excerpts', () => {
  beforeEach(() => {
    mocks.rows.mockReset()
    mocks.errorMock.mockReset()
  })

  it('derives excerpts for boilerplate and keeps normal ones', async () => {
    mocks.rows.mockResolvedValue([row('a', NORMAL_EXCERPT), row('b', BOILERPLATE)])
    const tree = await RelatedPosts(PROPS)
    const all = texts(tree)
    expect(all).toContain(NORMAL_EXCERPT)
    expect(all.some((t) => t.startsWith('Forecast accuracy collapses'))).toBe(true)
    expect(all.join(' ')).not.toContain('National Guard')
    expect(all.join(' ')).not.toContain('# H')
  })

  it('shows a related title without a stored brand suffix', async () => {
    mocks.rows.mockResolvedValue([
      { ...row('a', NORMAL_EXCERPT), title: 'Pipeline Velocity | Richard Hudson' },
    ])
    const tree = await RelatedPosts(PROPS)
    const html = renderToStaticMarkup(tree as ReactElement)
    const linkText = /<h3[^>]*><a [^>]*data-card-link[^>]*>([\s\S]*?)<\/a><\/h3>/
      .exec(html)?.[1]
      ?.replace(/<[^>]+>/g, '')
    expect(linkText).toBe('Pipeline Velocity')
    expect(html).not.toContain('Richard Hudson')
  })

  it('renders inline markdown in a related title with no literal markers', async () => {
    mocks.rows.mockResolvedValue([{ ...row('a', NORMAL_EXCERPT), title: '**Bold** move' }])
    const html = renderToStaticMarkup((await RelatedPosts(PROPS)) as ReactElement)
    const link = /<a [^>]*data-card-link[^>]*>([\s\S]*?)<\/a>/.exec(html)?.[1] ?? ''
    expect(link).toContain('<strong class="text-foreground">Bold</strong>')
    expect(link).not.toContain('*')
  })

  // Phase 47 (D-02): a lifted, stretched card with one title link; the article stays a Card.
  it('renders each related post as a lifted stretched Card with one title link', async () => {
    mocks.rows.mockResolvedValue([row('a', 'One.'), row('b', 'Two.')])
    const tree = await RelatedPosts(PROPS)
    const html = renderToStaticMarkup(tree as ReactElement)
    const articles = [...html.matchAll(/<article [^>]*>[\s\S]*?<\/article>/g)].map((m) => m[0])
    expect(articles).toHaveLength(2)
    for (const [i, article] of articles.entries()) {
      const open = /<article [^>]*>/.exec(article)?.[0] ?? ''
      expect(open).toContain('data-slot="card"')
      const classes = /class="([^"]*)"/.exec(open)?.[1]?.split(/\s+/) ?? []
      expect(classes).toEqual(
        expect.arrayContaining([
          'rounded-card',
          'hover-lift',
          'hover:border-primary/40',
          'p-6',
          'flex',
          'h-full',
          'flex-col',
          ...STRETCHED_CARD.split(/\s+/),
        ])
      )
      const anchors = article.match(/<a /g) ?? []
      expect(anchors).toHaveLength(1)
      const slug = i === 0 ? 'a' : 'b'
      expect(article).toMatch(
        new RegExp(`<h3[^>]*><a [^>]*data-card-link[^>]*><span>${slug}</span></a></h3>`)
      )
      expect(article).toContain('data-track-location="blog-related"')
      expect(article).toContain(`href="/blog/${slug}"`)
      expect(article).toMatch(/<\/h3><p /)
    }
  })

  it('passes the ids and a capped limit to the query', async () => {
    mocks.rows.mockResolvedValue([])
    await RelatedPosts(PROPS)
    await RelatedPosts({ ...PROPS, limit: 5 })
    await RelatedPosts({ ...PROPS, limit: 2 })
    expect(mocks.rows.mock.calls.map((c) => c[0])).toEqual([
      { currentId: 'x', categoryId: 'c1', tagIds: ['t1'], limit: 3 },
      { currentId: 'x', categoryId: 'c1', tagIds: ['t1'], limit: 3 },
      { currentId: 'x', categoryId: 'c1', tagIds: ['t1'], limit: 2 },
    ])
  })

  it('keeps the order the query returned', async () => {
    mocks.rows.mockResolvedValue([row('a', 'One.'), row('b', 'Two.'), row('c', 'Three.')])
    const html = renderToStaticMarkup((await RelatedPosts(PROPS)) as ReactElement)
    const hrefs = [...html.matchAll(/href="(\/blog\/[^"]+)"/g)].map((m) => m[1])
    expect(hrefs).toEqual(['/blog/a', '/blog/b', '/blog/c'])
  })

  it('renders nothing for zero rows', async () => {
    mocks.rows.mockResolvedValue([])
    expect(await RelatedPosts(PROPS)).toBeNull()
  })

  it('renders nothing and logs when the query fails', async () => {
    const failure = new Error('db down')
    mocks.rows.mockRejectedValue(failure)
    expect(await RelatedPosts(PROPS)).toBeNull()
    expect(mocks.errorMock).toHaveBeenCalledWith(
      'RelatedPosts DB query failed; rendering nothing',
      failure,
      { currentId: 'x' }
    )
  })
})
