// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Mock next/og's ImageResponse — the real one boots a satori font pipeline
// that's unsuitable for unit tests. We capture the constructor args so we
// can assert on the input that the route prepared (truncation, defaults).
// The route invokes `new ImageResponse(...)`, so the mock must be constructable
// (regular Response). Returning a plain function from vi.fn() doesn't satisfy
// the `new` operator — we hand back an actual class wrapping a Response.
const imageResponseCtor = vi.fn()
const { loadOgFontsMock } = vi.hoisted(() => ({
  loadOgFontsMock: vi.fn(async () => [
    { name: 'Playfair Display', data: Buffer.from([0, 1, 0, 0]), weight: 600, style: 'normal' },
    { name: 'Spline Sans', data: Buffer.from([0, 1, 0, 0]), weight: 600, style: 'normal' },
    { name: 'Geist', data: Buffer.from([0, 1, 0, 0]), weight: 400, style: 'normal' },
  ]),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/og-fonts', () => ({ loadOgFonts: loadOgFontsMock }))
vi.mock('next/og', () => ({
  ImageResponse: class MockImageResponse extends Response {
    constructor(
      element: unknown,
      opts: { headers?: Record<string, string>; fonts?: unknown } = {}
    ) {
      super('PNG_BYTES', {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          ...(opts.headers ?? {}),
        },
      })
      imageResponseCtor(element, opts)
    }
  },
}))

import { GET } from '@/app/api/og/route'
import { showcaseProjects } from '@/data/projects'

interface Node {
  props?: { style?: Record<string, unknown>; children?: unknown }
}

/** The element whose children equal `text`, found by walking the JSX tree. */
function nodeWithText(node: unknown, text: string): Node | undefined {
  if (!node || typeof node !== 'object') return undefined
  const el = node as Node
  const children = el.props?.children
  if (children === text) return el
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = nodeWithText(child, text)
    if (found) return found
  }
  return undefined
}

function req(query = '') {
  return new NextRequest(`http://localhost:3000/api/og${query}`)
}

describe('GET /api/og', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 image/png with default cache headers', async () => {
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(res.headers.get('Cache-Control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=86400'
    )
  })

  it('truncates oversized title/subtitle/category (DoS mitigation T-06-03)', async () => {
    const longTitle = 'A'.repeat(500)
    const longSubtitle = 'B'.repeat(500)
    const longCategory = 'C'.repeat(500)
    const res = await GET(
      req(
        `?title=${encodeURIComponent(longTitle)}&subtitle=${encodeURIComponent(longSubtitle)}&category=${encodeURIComponent(longCategory)}`
      )
    )
    expect(res.status).toBe(200)

    // Reach into the captured ImageResponse element tree to verify truncation.
    expect(imageResponseCtor).toHaveBeenCalledOnce()
    const firstCall = imageResponseCtor.mock.calls[0]
    expect(firstCall).toBeDefined()
    const tree = JSON.stringify(firstCall![0])
    // Title truncated at 120, subtitle at 80, category at 40.
    expect(tree).toContain('A'.repeat(120))
    expect(tree).not.toContain('A'.repeat(121))
    expect(tree).toContain('B'.repeat(80))
    expect(tree).not.toContain('B'.repeat(81))
    expect(tree).toContain('C'.repeat(40))
    expect(tree).not.toContain('C'.repeat(41))
  })

  it('applies sensible defaults when no query params are supplied', async () => {
    await GET(req())
    expect(imageResponseCtor).toHaveBeenCalled()
    const firstCall = imageResponseCtor.mock.calls[0]
    expect(firstCall).toBeDefined()
    const tree = JSON.stringify(firstCall![0])
    expect(tree).toContain('Richard Hudson')
  })

  it('passes 1200x630 dimensions to ImageResponse', async () => {
    await GET(req())
    expect(imageResponseCtor).toHaveBeenCalled()
    const firstCall = imageResponseCtor.mock.calls[0]
    expect(firstCall).toBeDefined()
    expect(firstCall![1]).toMatchObject({ width: 1200, height: 630 })
  })

  describe('blog cover variant (B-18)', () => {
    it('renders a 1200x750 (16:10) card with card-sized type', async () => {
      await GET(req('?title=Hello&category=Sales&variant=card'))
      const [element, opts] = imageResponseCtor.mock.calls[0] as [
        unknown,
        { width: number; height: number },
      ]
      expect(opts).toMatchObject({ width: 1200, height: 750 })
      const json = JSON.stringify(element)
      expect(json).toContain('Hello')
      expect(json).toContain('Sales')
      const sizes = [...json.matchAll(/"fontSize":"(\d+)px"/g)].map((m) => Number(m[1]))
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(48)
    })

    it('registers the brand faces and sets them on every text node', async () => {
      await GET(req('?title=Hello&category=Sales&variant=card'))
      const [element, opts] = imageResponseCtor.mock.calls[0] as [
        unknown,
        { fonts?: { name: string; weight: number; style: string }[] },
      ]
      expect(opts.fonts).toHaveLength(3)
      expect(opts.fonts?.map(({ name, weight, style }) => ({ name, weight, style }))).toEqual([
        { name: 'Playfair Display', weight: 600, style: 'normal' },
        { name: 'Spline Sans', weight: 600, style: 'normal' },
        { name: 'Geist', weight: 400, style: 'normal' },
      ])
      expect(nodeWithText(element, 'Hello')?.props?.style).toMatchObject({
        fontFamily: 'Playfair Display',
        fontSize: '88px',
        fontWeight: 600,
        lineHeight: 1.12,
        WebkitLineClamp: 4,
        WebkitBoxOrient: 'vertical',
        textOverflow: 'ellipsis',
      })
      expect(nodeWithText(element, 'Sales')?.props?.style).toMatchObject({
        fontFamily: 'Spline Sans',
        fontSize: '56px',
        fontWeight: 600,
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        display: 'block',
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
      })
      expect(nodeWithText(element, 'Richard Hudson')?.props?.style).toMatchObject({
        fontFamily: 'Spline Sans',
        fontSize: '56px',
        fontWeight: 600,
        lineHeight: 1.2,
      })
      const json = JSON.stringify(element)
      expect(json).not.toContain('system-ui')
      expect(json).not.toContain('"fontWeight":700')
    })

    it('renders no category node without a category', async () => {
      await GET(req('?title=Hello&variant=card'))
      const element = imageResponseCtor.mock.calls[0]![0]
      expect(nodeWithText(element, 'Hello')).toBeDefined()
      expect(JSON.stringify(element)).not.toContain('"textTransform":"uppercase"')
    })

    it('fails the request when a font cannot load, but not the default card', async () => {
      loadOgFontsMock.mockRejectedValueOnce(new Error('font missing'))
      await expect(GET(req('?title=Hello&variant=card'))).rejects.toThrow('font missing')
      const res = await GET(req('?title=Hello'))
      expect(res.status).toBe(200)
    })

    it('caches the cover at the CDN for a day, with a week of stale-while-revalidate', async () => {
      const res = await GET(req('?title=Hello&category=Sales&variant=card'))
      const cacheControl = res.headers.get('Cache-Control') ?? ''
      expect(cacheControl).toBe('public, s-maxage=86400, stale-while-revalidate=604800')
      expect(Number(/s-maxage=(\d+)/.exec(cacheControl)?.[1])).toBeGreaterThanOrEqual(86_400)
    })

    it.each(['other', 'CARD', 'card,card', ' card', ''])(
      'falls back to the default 1200x630 card, with default caching, for variant=%j',
      async (variant) => {
        imageResponseCtor.mockClear()
        const res = await GET(req(`?title=Hello&variant=${encodeURIComponent(variant)}`))
        expect(imageResponseCtor.mock.calls[0]![1]).toMatchObject({ width: 1200, height: 630 })
        expect(res.headers.get('Cache-Control')).toBe(
          'public, s-maxage=60, stale-while-revalidate=86400'
        )
      }
    )

    it('still truncates an oversized title on the cover', async () => {
      await GET(req(`?title=${'A'.repeat(500)}&variant=card`))
      const json = JSON.stringify(imageResponseCtor.mock.calls[0]![0])
      expect(json).toContain('A'.repeat(120))
      expect(json).not.toContain('A'.repeat(121))
    })
  })

  it('registers no fonts on the default card or the project card', async () => {
    await GET(req('?title=Hello'))
    await GET(req(`?project=${showcaseProjects[0]!.slug}`))
    for (const call of imageResponseCtor.mock.calls) {
      expect((call[1] as { fonts?: unknown }).fonts).toBeUndefined()
    }
    expect(loadOgFontsMock).not.toHaveBeenCalled()
  })

  describe('project branch', () => {
    const tree = async (q: string) => {
      imageResponseCtor.mockClear()
      const res = await GET(req(q))
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe(
        'public, s-maxage=60, stale-while-revalidate=86400'
      )
      return imageResponseCtor.mock.calls[0]![0]
    }
    const bySlug = (slug: string) => showcaseProjects.find((p) => p.slug === slug)!

    function walk(node: unknown, visit: (n: any) => void) {
      if (Array.isArray(node)) {
        for (const c of node) walk(c, visit)
        return
      }
      if (node && typeof node === 'object') {
        visit(node)
        walk((node as any).props?.children, visit)
      }
    }

    it('draws client, catalog title, legend, paired values and improvement', async () => {
      const el = await tree('?project=revenue-kpi')
      const t = JSON.stringify(el)
      expect(t).toContain(bySlug('revenue-kpi').client)
      expect(t).toContain(bySlug('revenue-kpi').title)
      expect(t).toContain('Before')
      expect(t).toContain('After')
      expect(t).toContain('82% → 94%')
      expect(t).toContain('Richard Hudson')
      expect(t).toContain('richardwhudsonjr.com')
    })

    it('ignores query title and subtitle when the project resolves to a catalog slug', async () => {
      const p = bySlug('revenue-kpi')
      const t = JSON.stringify(
        await tree(
          `?project=revenue-kpi&title=${encodeURIComponent('Fake Headline')}&subtitle=${encodeURIComponent('Forged subtitle')}`
        )
      )
      expect(t).not.toContain('Fake Headline')
      expect(t).not.toContain('Forged subtitle')
      expect(t).toContain(p.title)
      expect(t).toContain(p.description)
      // Same element tree as the plain project card, so the query cannot vary the render.
      expect(t).toBe(JSON.stringify(await tree('?project=revenue-kpi')))
    })

    it('leaves the default card honouring title and subtitle for an unknown project', async () => {
      const t = JSON.stringify(await tree('?project=nope&title=Blog%20Post&subtitle=Sub'))
      expect(t).toContain('Blog Post')
      expect(t).toContain('Sub')
    })

    it('stacks the paired before/after bars (no Fragment: satori lays one out as a row)', async () => {
      const el = await tree('?project=revenue-kpi')
      const fragment = Symbol.for('react.fragment')
      let fragments = 0
      let stacked = 0
      walk(el, (n) => {
        if (n.type === fragment) fragments++
        const style = n.props?.style
        const kids = n.props?.children
        if (
          style?.flexDirection === 'column' &&
          style?.marginTop === '8px' &&
          Array.isArray(kids) &&
          kids.length === 2
        ) {
          stacked++
        }
      })
      expect(fragments).toBe(0)
      expect(stacked).toBeGreaterThanOrEqual(2)
    })

    it('renders improvement-only rows without legend, catalog title by default', async () => {
      const el = await tree('?project=partner-performance')
      const t = JSON.stringify(el)
      expect(t).toContain('63% improvement')
      expect(t).toContain('22% improvement')
      expect(t).not.toContain('Before')
      expect(t).toContain(bySlug('partner-performance').title)
    })

    it('draws a mixed project paired-first, with its improvement rows in a bordered group and one legend', async () => {
      const el = await tree('?project=churn-retention')
      const t = JSON.stringify(el)
      expect(t.split('Before').length - 1).toBe(1)
      expect(t.split('After').length - 1).toBe(1)
      let group: any = null
      walk(el, (n) => {
        if (typeof n.props?.style?.borderTop === 'string' && n.props.style.borderTop.includes('#'))
          group = n
      })
      expect(group).not.toBeNull()
      const g = JSON.stringify(group)
      expect(g).toContain('18% improvement')
      expect(g).toContain('34% improvement')
      expect(g).not.toContain('→')
      expect(t.indexOf('14.2% → 10.9%')).toBeLessThan(t.indexOf('18% improvement'))
    })

    it('draws no bordered group for an improvement-only project', async () => {
      let bordered = 0
      walk(await tree('?project=partner-performance'), (n) => {
        if (typeof n.props?.style?.borderTop === 'string') bordered++
      })
      expect(bordered).toBe(0)
    })

    it('draws the Partnership onboarding pair', async () => {
      const t = JSON.stringify(await tree('?project=partnership-program-implementation'))
      expect(t).toContain('6+ weeks → 15 days')
      expect(t).toContain('Before')
      expect(t).toContain('After')
    })

    it.each(['nope', '../x', 'REVENUE-KPI', 'a'.repeat(101), ''])(
      'falls through silently for %s',
      async (slug) => {
        const base = JSON.stringify(await tree(''))
        const t = JSON.stringify(await tree(`?project=${slug}`))
        expect(t).toBe(base)
        if (slug) expect(t).not.toContain(slug)
      }
    )

    it.each(showcaseProjects.map((p) => p.slug))('satori-safe tree for %s', async (slug) => {
      const el = await tree(`?project=${slug}`)
      const bad: string[] = []
      walk(el, (n) => {
        const kids = ([] as unknown[])
          .concat(n.props?.children ?? [])
          .flat(Infinity)
          .filter((c) => c !== null && c !== false && c !== undefined)
        if (n.type === 'div' && kids.length > 1 && n.props.style?.display !== 'flex')
          bad.push('multi')
        const st = JSON.stringify(n.props?.style ?? {})
        if (/-webkit-box|WebkitLineClamp|grid|calc\(|var\(/.test(st)) bad.push(st)
      })
      expect(bad).toEqual([])
    })
  })
})
