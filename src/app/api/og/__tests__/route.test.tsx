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
const { loadOgFontsMock, loadOgHeadshotMock, findFirstMock, warnMock } = vi.hoisted(() => ({
  loadOgHeadshotMock: vi.fn(async () => 'data:image/jpeg;base64,AAAA'),
  findFirstMock: vi.fn(),
  warnMock: vi.fn(),
  // Real face bytes: the route measures text with them (og-text-fit parses the TTFs).
  loadOgFontsMock: vi.fn(async () => {
    const { readFileSync } = await import('node:fs')
    const face = (path: string) => readFileSync(path)
    return [
      {
        name: 'Playfair Display',
        data: face('src/lib/og-fonts/PlayfairDisplay-SemiBold.ttf'),
        weight: 600,
        style: 'normal',
      },
      {
        name: 'Spline Sans',
        data: face('src/lib/og-fonts/SplineSans-SemiBold.ttf'),
        weight: 600,
        style: 'normal',
      },
      {
        name: 'Geist',
        data: face('node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf'),
        weight: 400,
        style: 'normal',
      },
    ]
  }),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/og-fonts', () => ({ loadOgFonts: loadOgFontsMock }))
vi.mock('@/lib/og-headshot', () => ({ loadOgHeadshot: loadOgHeadshotMock }))
vi.mock('@/lib/db', () => ({ db: { query: { blogPosts: { findFirst: findFirstMock } } } }))
vi.mock('@/lib/logger', () => ({ logger: { warn: warnMock, error: vi.fn(), info: vi.fn() } }))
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
import { OG_PAGES } from '@/data/og-pages'
import { showcaseProjects } from '@/data/projects'
import { palette } from '@/lib/palette'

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

const PAGE_CACHE = 'public, s-maxage=86400, stale-while-revalidate=604800'
const FALLBACK_CACHE = 'public, s-maxage=60'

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

const lastCall = () => imageResponseCtor.mock.calls.at(-1)! as [unknown, any]

/** Asserts the last render was the 1200x750 cover with the day-long cache; returns its element tree. */
function expectCover(res: Response) {
  const [element, opts] = lastCall()
  expect(opts).toMatchObject({ width: 1200, height: 750 })
  expect(res.headers.get('Cache-Control')).toBe(PAGE_CACHE)
  return element
}

describe('GET /api/og', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findFirstMock.mockReset()
  })

  describe('page card', () => {
    it('draws registry text, byline, domain, bar and headshot at 1200x630', async () => {
      const res = await GET(req('?page=tools'))
      expect(res.status).toBe(200)
      expect(res.headers.get('Content-Type')).toBe('image/png')
      expect(res.headers.get('Cache-Control')).toBe(PAGE_CACHE)
      const [element, opts] = lastCall()
      expect(opts).toMatchObject({ width: 1200, height: 630 })
      expect(opts.fonts).toHaveLength(3)
      const json = JSON.stringify(element)
      expect(json).toContain(OG_PAGES.tools.heading)
      expect(json).toContain(OG_PAGES.tools.subtitle)
      expect(json).toContain('Richard Hudson')
      expect(json).toContain(' · Revenue Operations')
      expect(json).toContain('richardwhudsonjr.com')
      let bar: any
      let img: any
      walk(element, (n) => {
        if (n.props?.style?.height === '8px') bar = n
        if (n.type === 'img') img = n
      })
      expect(bar.props.style).toMatchObject({
        width: '570px',
        height: '8px',
        backgroundColor: palette.primary,
      })
      expect(img.props).toMatchObject({
        src: 'data:image/jpeg;base64,AAAA',
        width: 630,
        height: 630,
      })
      expect(img.props.style).toMatchObject({ width: '630px', height: '630px', objectFit: 'cover' })
      expect(nodeWithText(element, OG_PAGES.tools.heading)?.props?.style).toMatchObject({
        fontFamily: 'Playfair Display',
        fontSize: '56px',
        fontWeight: 600,
        lineHeight: 1.12,
        WebkitLineClamp: 3,
        textOverflow: 'ellipsis',
      })
      expect(nodeWithText(element, OG_PAGES.tools.subtitle)?.props?.style).toMatchObject({
        fontFamily: 'Spline Sans',
        fontSize: '28px',
        fontWeight: 600,
        WebkitLineClamp: 3,
      })
    })

    it('sets a brand face and weight 600 on every text node, with no system-ui', async () => {
      for (const q of ['?page=about', `?project=${showcaseProjects[0]!.slug}`, '?variant=card']) {
        imageResponseCtor.mockClear()
        await GET(req(q))
        const bad: string[] = []
        walk(lastCall()[0], (n) => {
          const kids = ([] as unknown[]).concat(n.props?.children ?? []).flat(Infinity)
          if (!kids.some((c) => (typeof c === 'string' && c !== '') || typeof c === 'number'))
            return
          const st = n.props?.style ?? {}
          if (!['Playfair Display', 'Spline Sans'].includes(st.fontFamily) || st.fontWeight !== 600)
            bad.push(`${q}: ${JSON.stringify(kids)}`)
        })
        expect(bad).toEqual([])
        const json = JSON.stringify(lastCall()[0])
        expect(json).not.toContain('system-ui')
        expect(json).not.toMatch(/"fontWeight":(400|500|700)/)
      }
    })

    it.each([
      '',
      '?page=nope',
      '?page=__proto__',
      '?page=constructor',
      `?page=${'a'.repeat(61)}`,
      '?page=HOME',
    ])('draws the home card for %j', async (q) => {
      await GET(req(q))
      const base = JSON.stringify(lastCall()[0])
      expect(base).toContain(OG_PAGES.home.heading)
      expect(base).toContain(OG_PAGES.home.subtitle)
      imageResponseCtor.mockClear()
      await GET(req('?page=home'))
      expect(base).toBe(JSON.stringify(lastCall()[0]))
    })

    it.each(['', '&page=about', '&variant=card', '&project=nope', '&post=nope'])(
      'never draws title, subtitle or category params (%j)',
      async (extra) => {
        findFirstMock.mockResolvedValue(undefined)
        await GET(req(`?title=X1&subtitle=Y1&category=Z1${extra}`))
        const json = JSON.stringify(lastCall()[0])
        for (const forged of ['X1', 'Y1', 'Z1']) expect(json).not.toContain(forged)
      }
    )

    it('fails the request when the headshot or a font cannot load', async () => {
      loadOgHeadshotMock.mockRejectedValueOnce(new Error('headshot missing'))
      await expect(GET(req('?page=about'))).rejects.toThrow('headshot missing')
      loadOgFontsMock.mockRejectedValueOnce(new Error('font missing'))
      await expect(GET(req('?page=about'))).rejects.toThrow('font missing')
      loadOgFontsMock.mockRejectedValueOnce(new Error('font missing'))
      await expect(GET(req(`?project=${showcaseProjects[0]!.slug}`))).rejects.toThrow(
        'font missing'
      )
      loadOgFontsMock.mockRejectedValueOnce(new Error('font missing'))
      await expect(GET(req('?variant=card'))).rejects.toThrow('font missing')
    })
  })

  describe('blog cover variant (B-18)', () => {
    it('draws the home heading at 1200x750 with no category when no post is given', async () => {
      const element = expectCover(await GET(req('?variant=card')))
      expect(nodeWithText(element, OG_PAGES.home.heading)).toBeDefined()
      expect(JSON.stringify(element)).not.toContain('"textTransform":"uppercase"')
      const sizes = [...JSON.stringify(element).matchAll(/"fontSize":"(\d+)px"/g)].map((m) =>
        Number(m[1])
      )
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(48)
    })

    it('keeps the cover type: Playfair 88px title clamped to 4, Spline 56px labels', async () => {
      findFirstMock.mockResolvedValue({ title: 'Hello', category: { name: 'Sales' } })
      await GET(req('?post=hello&variant=card'))
      const element = lastCall()[0]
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
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
      })
      expect(nodeWithText(element, 'Richard Hudson')?.props?.style).toMatchObject({
        fontFamily: 'Spline Sans',
        fontSize: '56px',
        fontWeight: 600,
      })
    })

    it.each(['other', 'CARD', 'card,card', ' card', ''])(
      'falls back to the 1200x630 page card for variant=%j',
      async (variant) => {
        await GET(req(`?variant=${encodeURIComponent(variant)}`))
        expect(lastCall()[1]).toMatchObject({ width: 1200, height: 630 })
      }
    )
  })

  describe('post branch', () => {
    const found = {
      title: 'Pipeline Hygiene | Richard Hudson',
      category: { name: 'Revenue Operations' },
    }

    it('draws a found post as a page card with its title and category', async () => {
      findFirstMock.mockResolvedValue(found)
      const res = await GET(req('?post=pipeline-hygiene'))
      const [element, opts] = lastCall()
      expect(opts).toMatchObject({ width: 1200, height: 630 })
      expect(res.headers.get('Cache-Control')).toBe(PAGE_CACHE)
      expect(nodeWithText(element, 'Pipeline Hygiene')).toBeDefined()
      expect(nodeWithText(element, 'Revenue Operations')).toBeDefined()
      expect(JSON.stringify(element)).toContain('AAAA')
    })

    it('draws a found post as the 1200x750 cover with variant=card', async () => {
      findFirstMock.mockResolvedValue(found)
      const element = expectCover(await GET(req('?post=pipeline-hygiene&variant=card')))
      expect(nodeWithText(element, 'Pipeline Hygiene')).toBeDefined()
      expect(nodeWithText(element, 'Revenue Operations')).toBeDefined()
    })

    it('uses the blog subtitle for a post without a category, and no cover category', async () => {
      findFirstMock.mockResolvedValue({ title: 'Plain', category: null })
      await GET(req('?post=plain'))
      expect(nodeWithText(lastCall()[0], OG_PAGES.blog.subtitle)).toBeDefined()
      await GET(req('?post=plain&variant=card'))
      expect(JSON.stringify(lastCall()[0])).not.toContain('"textTransform":"uppercase"')
    })

    it('cuts a long DB title to 120 and category to 40', async () => {
      findFirstMock.mockResolvedValue({
        // Narrow glyphs, so the 120 / 40 characters left after the cut still fit the card.
        title: 'i'.repeat(300),
        category: { name: 'I'.repeat(80) },
      })
      await GET(req('?post=long&variant=card'))
      const json = JSON.stringify(lastCall()[0])
      expect(json).toContain('i'.repeat(120))
      expect(json).not.toContain('i'.repeat(121))
      expect(json).toContain('I'.repeat(40))
      expect(json).not.toContain('I'.repeat(41))
    })

    it('reads only title and category.name of a published, live post', async () => {
      findFirstMock.mockResolvedValue(found)
      await GET(req('?post=pipeline-hygiene'))
      expect(findFirstMock).toHaveBeenCalledOnce()
      const arg = findFirstMock.mock.calls[0]![0]
      expect(arg.columns).toEqual({ title: true })
      expect(arg.with).toEqual({ category: { columns: { name: true } } })
      const where = JSON.stringify(arg.where, (k, v) => (k === 'table' ? undefined : v))
      expect(where).toContain('PUBLISHED')
      expect(where).toContain('pipeline-hygiene')
      expect(where).toContain('is null')
    })

    it('answers unknown, draft and deleted posts identically with the short-cache home card', async () => {
      findFirstMock.mockResolvedValue(undefined)
      for (const variant of ['', '&variant=card']) {
        const res = await GET(req(`?post=draft-post${variant}`))
        expect(res.status).toBe(200)
        expect(res.headers.get('Cache-Control')).toBe(FALLBACK_CACHE)
        expect(nodeWithText(lastCall()[0], OG_PAGES.home.heading)).toBeDefined()
      }
      expect(lastCall()[1]).toMatchObject({ width: 1200, height: 750 })
    })

    it('retries once then falls back with a warning when the database fails', async () => {
      findFirstMock.mockRejectedValue(new Error('neon down'))
      const res = await GET(req('?post=pipeline-hygiene'))
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe(FALLBACK_CACHE)
      expect(findFirstMock).toHaveBeenCalledTimes(2)
      expect(warnMock).toHaveBeenCalledOnce()
      expect(nodeWithText(lastCall()[0], OG_PAGES.home.heading)).toBeDefined()
    })

    it.each(['Bad Slug', 'a'.repeat(101), '../x', ''])(
      'falls back without a query for malformed slug %j',
      async (slug) => {
        const res = await GET(req(`?post=${encodeURIComponent(slug)}`))
        expect(findFirstMock).not.toHaveBeenCalled()
        expect(res.headers.get('Cache-Control')).toBe(FALLBACK_CACHE)
        expect(nodeWithText(lastCall()[0], OG_PAGES.home.heading)).toBeDefined()
      }
    )

    it('never draws a forged title next to a post', async () => {
      findFirstMock.mockResolvedValue(found)
      await GET(req('?post=x&title=Forged'))
      expect(JSON.stringify(lastCall()[0])).not.toContain('Forged')
    })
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

    it('draws the home card for an unknown project and ignores the query text', async () => {
      imageResponseCtor.mockClear()
      await GET(req('?project=nope&title=Blog%20Post&subtitle=Sub'))
      const t = JSON.stringify(lastCall()[0])
      expect(t).toContain(OG_PAGES.home.heading)
      expect(t).not.toContain('Blog Post')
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
        await GET(req(''))
        const base = JSON.stringify(lastCall()[0])
        await GET(req(`?project=${slug}`))
        const t = JSON.stringify(lastCall()[0])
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
