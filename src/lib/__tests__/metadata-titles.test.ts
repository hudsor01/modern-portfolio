// @vitest-environment node
import { beforeAll, describe, it, expect, vi } from 'vitest'
import type { Metadata } from 'next'
import { baseMetadata, generateMetadata } from '@/app/shared-metadata'
import { BRAND, brandTitle, stripBrandSuffix } from '@/lib/brand'
import { ogImageUrl } from '@/lib/absolute-url'
import { OG_PAGES } from '@/data/og-pages'

function countBrand(s: string): number {
  return s.split(BRAND).length - 1
}

function resolveTitle(metadata: Metadata): string {
  const t = metadata.title
  if (t && typeof t === 'object' && 'absolute' in t && t.absolute) return t.absolute
  const template = (baseMetadata.title as { template: string }).template
  const raw =
    typeof t === 'string' ? t : ((t as { default?: string } | null | undefined)?.default ?? '')
  return template.replace('%s', raw)
}

describe('title builder', () => {
  it('brandTitle appends the brand once and is idempotent', () => {
    expect(brandTitle('Contact: Revenue Operations Consulting')).toBe(
      'Contact: Revenue Operations Consulting | Richard Hudson'
    )
    // Home's leading-brand shape is handled by absoluteTitle, not brandTitle.
    expect(brandTitle(brandTitle('X'))).toBe(brandTitle('X'))
  })

  it('stripBrandSuffix removes trailing brand with any separator', () => {
    expect(stripBrandSuffix('Salesloft Basics | Richard Hudson')).toBe('Salesloft Basics')
    expect(stripBrandSuffix('Salesloft Basics – Richard Hudson')).toBe('Salesloft Basics')
    expect(stripBrandSuffix('Salesloft Basics — Richard Hudson')).toBe('Salesloft Basics')
    expect(stripBrandSuffix('Salesloft Basics - richard hudson  ')).toBe('Salesloft Basics')
    expect(stripBrandSuffix('  Plain Title ')).toBe('Plain Title')
    expect(stripBrandSuffix('Richard Hudson')).toBe('')
  })

  it('stripBrandSuffix keeps a title that merely ends with the name (no separator)', () => {
    expect(stripBrandSuffix('Interview with Richard Hudson')).toBe('Interview with Richard Hudson')
    expect(stripBrandSuffix('  Interview with Richard Hudson  ')).toBe(
      'Interview with Richard Hudson'
    )
    expect(stripBrandSuffix('Interview with Richard Hudson | Richard Hudson')).toBe(
      'Interview with Richard Hudson'
    )
  })

  it('brandTitle only treats a trailing " | brand" as already branded', () => {
    expect(brandTitle('Interview with Richard Hudson')).toBe(
      'Interview with Richard Hudson | Richard Hudson'
    )
    expect(brandTitle('Richard Hudson on RevOps')).toBe('Richard Hudson on RevOps | Richard Hudson')
    expect(brandTitle('Post | Richard Hudson')).toBe('Post | Richard Hudson')
  })

  it('brandTitle normalizes any separated brand suffix to " | brand" without doubling', () => {
    expect(brandTitle('Post – Richard Hudson')).toBe('Post | Richard Hudson')
    expect(brandTitle('Post — Richard Hudson')).toBe('Post | Richard Hudson')
    expect(brandTitle('Post - Richard Hudson')).toBe('Post | Richard Hudson')
    expect(brandTitle('Richard Hudson')).toBe('Richard Hudson')
  })

  it('stripBrandSuffix ignores a hyphen glued to the previous word', () => {
    expect(stripBrandSuffix('Anti-Richard Hudson')).toBe('Anti-Richard Hudson')
    expect(stripBrandSuffix('Post|Richard Hudson')).toBe('Post|Richard Hudson')
  })

  it('stripBrandSuffix is linear on pathological input', () => {
    const start = performance.now()
    stripBrandSuffix(' '.repeat(10_000))
    expect(performance.now() - start).toBeLessThan(50)
  })

  it('generateMetadata brands OG/Twitter once and keeps the page title bare', () => {
    const m = generateMetadata({ title: 'X', description: 'd', path: '/x' })
    expect(m.title).toBe('X')
    expect(m.openGraph?.title).toBe('X | Richard Hudson')
    expect(m.twitter?.title).toBe('X | Richard Hudson')
    const images = m.openGraph?.images as { alt?: string }[]
    expect(images[0]?.alt).toBe(brandTitle(OG_PAGES.home.heading))
  })

  it('ogProject switches the card to the generated project preview', () => {
    const m = generateMetadata({
      title: 'X',
      description: 'd',
      path: '/projects/x',
      ogProject: 'revenue-kpi',
    })
    const images = m.openGraph?.images as { url: string; alt?: string }[]
    expect(images[0]?.url).toContain('project=revenue-kpi')
    expect(images[0]?.alt).toBe('X results preview')
    const tw = (m.twitter?.images ?? []) as string[]
    expect(tw[0]).toContain('project=revenue-kpi')
    const custom = generateMetadata({
      title: 'X',
      description: 'd',
      path: '/projects/x',
      ogProject: 'revenue-kpi',
      ogAlt: 'Y',
    })
    const ci = (custom.openGraph?.images ?? []) as { alt?: string }[]
    expect(ci[0]?.alt).toBe('Y')
  })

  it('ogImageUrl takes only a page, project or post key', async () => {
    const origin = 'https://richardwhudsonjr.com'
    expect(ogImageUrl({ page: 'tools' })).toBe(`${origin}/api/og?page=tools`)
    expect(ogImageUrl({ project: 'revenue-kpi' })).toBe(`${origin}/api/og?project=revenue-kpi`)
    expect(ogImageUrl({ post: 'a-b' })).toBe(`${origin}/api/og?post=a-b`)
    for (const url of [ogImageUrl({ page: 'blog' }), ogImageUrl({ project: 'x' })]) {
      expect(url).not.toMatch(/title=|subtitle=|category=/)
    }
  })

  it('defaults the share card to the home page card with a registry alt', () => {
    const m = generateMetadata({ title: 'X', description: 'd', path: '/x' })
    const home = ogImageUrl({ page: 'home' })
    expect(m.openGraph?.images).toEqual([
      { url: home, width: 1200, height: 630, alt: brandTitle(OG_PAGES.home.heading) },
    ])
    expect(m.twitter?.images).toEqual([home])
  })

  it('ogPage picks the registry card and its alt', () => {
    const m = generateMetadata({ title: 'X', description: 'd', path: '/x', ogPage: 'about' })
    const images = m.openGraph?.images as { url: string; alt?: string }[]
    expect(images[0]?.url).toMatch(/\/api\/og\?page=about$/)
    expect(images[0]?.alt).toBe('About Richard Hudson | Richard Hudson')
    expect(m.twitter?.images).toEqual([images[0]?.url])
  })

  it('the root default share image is the home card at 1200x630', () => {
    const home = ogImageUrl({ page: 'home' })
    expect(baseMetadata.openGraph?.images).toEqual([
      { url: home, width: 1200, height: 630, alt: brandTitle(OG_PAGES.home.heading) },
    ])
    expect(baseMetadata.twitter?.images).toEqual([home])
  })

  it('absoluteTitle bypasses the template', () => {
    const t = 'Richard Hudson | RevOps Professional in Dallas-Fort Worth'
    const m = generateMetadata({ title: t, description: 'd', path: '/', absoluteTitle: true })
    expect(m.title).toEqual({ absolute: t })
    expect(m.openGraph?.title).toBe(t)
    expect(m.twitter?.title).toBe(t)
    expect(resolveTitle(m)).toBe(t)
    expect(countBrand(resolveTitle(m))).toBe(1)
  })
})

const mocks = vi.hoisted(() => {
  const post = {
    id: 'p1',
    slug: 'mock-post',
    name: 'Mock Category',
    posts: [] as unknown[],
    title: 'Mock Post',
    contentType: 'MARKDOWN',
    status: 'PUBLISHED',
    deletedAt: null,
    scheduledAt: null,
    authorId: 'a1',
    author: null,
    categoryId: 'c1',
    viewCount: 0,
    likeCount: 0,
    shareCount: 0,
    commentCount: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    image: null,
    metaTitle: 'Mock Post | Richard Hudson',
    metaDescription: 'desc',
    excerpt: 'excerpt',
    content: 'body',
    keywords: [],
    featuredImage: null,
    featuredImageAlt: null,
    publishedAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    category: {
      id: 'c1',
      name: 'Mock Category',
      slug: 'mock-category',
      description: null,
      color: null,
      icon: null,
      postCount: 0,
      totalViews: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    tags: [],
  }
  // Thenable chain that resolves to the supplied rows for any drizzle builder call.
  const chain = (rows: unknown[]): unknown =>
    new Proxy(() => undefined, {
      get: (_t, prop) => {
        if (prop === 'then') return (res: (v: unknown) => void) => res(rows)
        return () => chain(rows)
      },
      apply: () => chain(rows),
    })
  // The db module both '@/lib/db' and '@/db' resolve to: every query yields the one mock post.
  const dbModule = () => ({
    db: {
      select: () => chain([post]),
      execute: async () => ({ rows: [] }),
      query: new Proxy(
        {},
        {
          get: () => ({
            findFirst: async () => post,
            findMany: async () => [post],
          }),
        }
      ),
    },
  })
  return { post, chain, dbModule }
})

vi.mock('server-only', () => ({}))
vi.mock('@/lib/projects', () => ({
  getProjects: async () => [],
  getProject: async () => ({
    slug: 'mock-project',
    title: 'Mock Project',
    description: 'Mock project description',
    image: null,
  }),
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT')
  },
  usePathname: () => '/',
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/lib/logger', () => {
  const l = { debug() {}, info() {}, warn() {}, error() {}, fatal() {} }
  return { logger: l, createContextLogger: () => l }
})
vi.mock('@/lib/db', () => mocks.dbModule())
vi.mock('@/db', () => mocks.dbModule())

interface RouteModule {
  metadata?: Metadata
  generateMetadata?: (props: unknown) => Promise<Metadata> | Metadata
}

function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && 'absolute' in value) {
    return (value as { absolute: string }).absolute
  }
  return undefined
}

describe('every route', () => {
  const modules = import.meta.glob<RouteModule>([
    '/src/app/**/page.tsx',
    '/src/app/**/not-found.tsx',
  ])
  const keys = Object.keys(modules).sort()
  const loaded = new Map<string, RouteModule | undefined>()

  // Importing every page module is the slow part (4.6-4.9 s on CI, against the 5 s
  // per-test default). Load them once here, under a budget of their own, so the
  // tests below time only their checks.
  beforeAll(async () => {
    for (const key of keys) loaded.set(key, await modules[key]?.())
  }, 60_000)

  it('discovers every page and not-found module', () => {
    expect(keys.length).toBeGreaterThanOrEqual(31)
  })

  it('brands every title exactly once with a single separator', async () => {
    const failures: string[] = []
    for (const key of keys) {
      const mod = loaded.get(key)
      let meta: Metadata | undefined = mod?.metadata
      if (!meta && mod?.generateMetadata) {
        meta = await mod.generateMetadata({
          params: Promise.resolve({ slug: 'mock-post' }),
          searchParams: Promise.resolve({}),
        })
      }
      if (!meta) {
        failures.push(`${key}: no metadata`)
        continue
      }
      const title = resolveTitle(meta)
      const is404 = key.endsWith('not-found.tsx')
      if (is404) {
        if (!title.startsWith('404'))
          failures.push(`${key}: 404 title must start with 404 (${title})`)
        continue
      }
      if (countBrand(title) !== 1) failures.push(`${key}: brand count in "${title}"`)
      if (title.split(' | ').length !== 2) failures.push(`${key}: separators in "${title}"`)
      if (title.includes(' — ') || title.includes(' - '))
        failures.push(`${key}: dash joiner in "${title}"`)
      for (const [name, t] of [
        ['openGraph', textOf(meta.openGraph?.title)],
        ['twitter', textOf(meta.twitter?.title)],
      ] as const) {
        if (t !== undefined && countBrand(t) !== 1) failures.push(`${key}: ${name} title "${t}"`)
      }
    }
    expect(failures).toEqual([])
  })

  it('does not double the brand for a DB metaTitle that already carries it', async () => {
    const mod = await modules['/src/app/blog/[slug]/page.tsx']?.()
    const meta = await mod?.generateMetadata?.({
      params: Promise.resolve({ slug: 'mock-post' }),
      searchParams: Promise.resolve({}),
    })
    expect(meta && resolveTitle(meta)).toBe('Mock Post | Richard Hudson')
  })

  it('renders a title that fits only without the brand unbranded on all three surfaces', async () => {
    const saved = {
      title: mocks.post.title,
      metaTitle: mocks.post.metaTitle,
      name: mocks.post.name,
    }
    mocks.post.title = 'Running an MDF Program Finance Can Actually Trust'
    mocks.post.metaTitle = mocks.post.title
    mocks.post.name = 'Revenue Operations and Sales Technology'
    try {
      for (const key of [
        '/src/app/blog/[slug]/page.tsx',
        '/src/app/blog/category/[slug]/page.tsx',
      ]) {
        const mod = await modules[key]?.()
        const meta = await mod?.generateMetadata?.({
          params: Promise.resolve({ slug: 'mock-post' }),
          searchParams: Promise.resolve({}),
        })
        if (!meta) throw new Error(`${key}: no metadata`)
        const title = resolveTitle(meta)
        expect(meta.title, key).toHaveProperty('absolute')
        expect(countBrand(title), key).toBe(0)
        expect(title.length, key).toBeLessThanOrEqual(60)
        expect(textOf(meta.openGraph?.title), key).toBe(title)
        expect(textOf(meta.twitter?.title), key).toBe(title)
      }
    } finally {
      Object.assign(mocks.post, saved)
    }
  })

  it('home title is absolute and exact', async () => {
    const mod = await modules['/src/app/page.tsx']?.()
    expect(mod?.metadata && resolveTitle(mod.metadata)).toBe(
      'Richard Hudson | RevOps Professional in Dallas-Fort Worth'
    )
  })
})
