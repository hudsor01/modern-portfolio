/**
 * Prints, as JSON on stdout, the production server render of a fixture post and its
 * table-of-contents entries, with no database:
 *   bun e2e/_helpers/blog-toc-fixture.ts
 * The markup is the real BlogPostLayout (renderBlogBody -> server sanitizer -> postToc),
 * wrapped like src/app/blog/[slug]/page.tsx. Next resolves `server-only` to an empty
 * module under its react-server condition and Bun resolves @sentry/nextjs to a build
 * that needs the uninstalled @sentry/bun, so both are registered as runtime modules
 * before the app is imported (dynamically: static imports hoist above the plugin).
 * The Sentry stub throws on every capture, so a fail-closed logger path exits non-zero
 * instead of rendering an empty table of contents.
 */
import type { BlogPostData } from '../../src/types/api'

export interface TocFixture {
  main: string
  entries: { id: string; text: string }[]
}

type ModuleFactory = () => { exports: Record<string, unknown>; loader: 'object' }
const bun = (
  globalThis as unknown as {
    Bun: {
      plugin(p: {
        name: string
        setup(build: { module(specifier: string, factory: ModuleFactory): void }): void
      }): void
    }
  }
).Bun

function refuse(name: string) {
  return (): never => {
    throw new Error(`Sentry.${name} was called while rendering the TOC fixture`)
  }
}

bun.plugin({
  name: 'toc-fixture-shims',
  setup(build) {
    build.module('server-only', () => ({ exports: {}, loader: 'object' }))
    build.module('@sentry/nextjs', () => ({
      exports: {
        captureException: refuse('captureException'),
        captureMessage: refuse('captureMessage'),
        addBreadcrumb: () => undefined,
      },
      loader: 'object',
    }))
  },
})

const HEADINGS = [
  'Why pipeline coverage misleads',
  'Stage definitions that hold up',
  'FAQ',
  'FAQ',
  'Revenue'.repeat(9).slice(0, 60),
  'Pricing &amp; Plans',
  'Forecast categories',
  'Win rates by segment',
  'Deal velocity',
  'Coverage by quarter',
  'Hygiene rules',
  'What to change first',
]
const SENTENCES = [
  'Coverage is a ratio, and a ratio hides the shape of the pipeline behind it.',
  'A quarter that looks full can still be thin where deals actually close.',
  'Stage definitions only help when every rep reads them the same way.',
  'Forecast calls improve once the inputs are written down and reviewed weekly.',
  'Win rates move with segment mix more than with any single process change.',
  'Clean data is the cheapest improvement most revenue teams never make.',
]
const paragraph = (seed: number) =>
  `<p>${Array.from({ length: 5 }, (_, i) => SENTENCES[(seed + i) % SENTENCES.length]).join(' ')}</p>`

const content = HEADINGS.map(
  (h, i) =>
    `<h2>${h}</h2>${[0, 1, 2].map((p) => paragraph(i * 3 + p)).join('')}`,
).join('')

const FIXTURE_POST: BlogPostData = {
  id: 'toc-fixture',
  title: 'Table of contents fixture',
  slug: 'toc-fixture',
  excerpt: 'A fixture post for the table of contents.',
  content,
  contentType: 'HTML',
  status: 'PUBLISHED',
  keywords: [],
  publishedAt: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  authorId: 'toc-fixture-author',
  viewCount: 0,
  likeCount: 0,
  shareCount: 0,
  commentCount: 0,
  wordCount: 1000,
  readingTime: 5,
  author: {
    id: 'toc-fixture-author',
    name: 'Richard Hudson',
    email: 'fixture@example.com',
    slug: 'richard-hudson',
    totalPosts: 1,
    totalViews: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    avatar: '/images/richard.jpg',
    bio: 'Revenue Operations Professional with expertise in data analytics, process optimization, and business intelligence. Passionate about turning data into actionable business insights.',
  },
}

function fail(message: string): never {
  throw new Error(`TOC fixture: ${message}`)
}

const { createElement } = await import('react')
const { renderToString } = await import('react-dom/server')
const { BlogPostLayout } = await import('../../src/app/blog/_components/blog-post-layout')
const { sanitizedBodyParts } = await import('../../src/app/blog/_components/blog-post-body')
const { postToc } = await import('../../src/lib/blog-toc')
const { SECTION_RHYTHM } = await import('../../src/lib/section-rhythm')
const { displayPostTitle } = await import('../../src/lib/brand')

const title = displayPostTitle(FIXTURE_POST.title)
const entries = postToc(
  sanitizedBodyParts({ content, contentType: FIXTURE_POST.contentType, title }),
)
const main = renderToString(
  createElement(
    'div',
    { className: SECTION_RHYTHM.top, 'data-rhythm': 'top' },
    createElement(BlogPostLayout, { post: FIXTURE_POST }),
  ),
)

const ids = entries.map((e) => e.id)
if (entries.length !== 12) fail(`expected 12 entries, got ${entries.length}`)
if (new Set(ids).size !== ids.length) fail('entry ids are not unique')
if (ids[2] !== 'user-content-faq' || ids[3] !== 'user-content-faq-2') {
  fail(`FAQ ids are ${ids[2]}, ${ids[3]}`)
}
if (main.split('<h2 id="user-content-').length - 1 !== 12) fail('expected 12 served H2 ids')
if (!main.includes('id="post-toc-label"')) fail('no table of contents in the markup')
if (main.split('<details').length - 1 !== 1) fail('expected one mobile disclosure')

process.stdout.write(JSON.stringify({ main, entries } satisfies TocFixture))
