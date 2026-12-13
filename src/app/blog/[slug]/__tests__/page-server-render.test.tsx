// @vitest-environment node
import { type DefaultTreeAdapterTypes, parse } from 'parse5'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The real server render of /blog/[slug] (page, BlogPostLayout, BlogPostBody,
 * BlogPostArticle's server branch). Only the database read is mocked, so nothing
 * is written. Node environment: no `window`, so BlogPostArticle renders the parts
 * exactly as they are served on a hard load. Pins what the server render owns:
 * the served body is sanitized (src/lib/blog-sanitize.server.ts), the
 * table-scroll wrapper and focusable pre boxes are in it, and nothing on the
 * path loads jsdom (it failed to load on Vercel; see
 * src/lib/__tests__/no-server-jsdom.test.ts).
 */

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), logError: vi.fn() }))

// BlogPostBody's server sanitizer is 'server-only'; the render here runs it as the server would.
vi.mock('server-only', () => ({}))
vi.mock('jsdom', () => {
  throw new Error('the /blog/[slug] server render must not load jsdom')
})
vi.mock('@/lib/db', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).dbQueryModule('blogPosts', {
    findFirst: mocks.findFirst,
  })
)
vi.mock('next/navigation', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).notFoundModule()
)
vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: mocks.logError,
    debug: vi.fn(),
  }),
}))
vi.mock('@/components/layout/navbar', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('Navbar')
)
vi.mock('@/components/blog/related-posts', async () =>
  (await import('@/lib/__tests__/_shared/blog-page-mocks')).nullComponents('RelatedPosts')
)

import { activeContent } from '@/lib/__tests__/blog-sanitize-fixtures'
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

/** A stored HTML body full of attacks around legitimate content. */
const HOSTILE_HTML = [
  // First: wrapTables stops rewriting at the first <svg>/<math>/<noscript>.
  '<table><tr><td>1</td></tr></table>',
  '<h2 id="pricing" onclick="alert(1)" style="position:fixed">Pricing</h2>',
  '<p><a href="#pricing">Jump</a> <a href="javascript:alert(1)">js</a> ',
  '<a href="https://e.example/" target="_blank">ext</a> <img src="x" onerror="alert(1)">',
  '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="></p>',
  '<script>alert(1)</script><iframe srcdoc="<script>alert(1)</script>"></iframe>',
  '<svg><script>alert(1)</script></svg><math><mi><a href="javascript:alert(1)">m</a></mi></math>',
  '<form action="/x"><input name="a"><button formaction="javascript:alert(1)">b</button></form>',
  '<object data="/x.swf"></object><embed src="/x.swf"><style>body{display:none}</style>',
  '<p id="__next_f" class="fixed inset-0" aria-owns="mobile-menu">clobber</p>',
  // Last: `</noscript>` cannot close it past the open <p>, so it swallows the rest.
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
].join('')

/**
 * The checker needs a DOM. The real jsdom is imported here, by the test, after
 * the page rendered: the mock above still fails any page module that imports it.
 */
async function realJsdom() {
  return ((await vi.importActual('jsdom')) as JsdomModule).JSDOM
}

/** The part of jsdom's API used here (the package ships no types). */
interface JsdomModule {
  JSDOM: new (html: string) => { window: { document: Document } }
}

/** Lists active or off-policy markup in an article body fragment. */
async function activeIn(fragment: string): Promise<string[]> {
  const JSDOM = await realJsdom()
  return activeContent(fragment, (doc) => new JSDOM(doc).window.document)
}

/** The inner HTML of the served `.blog-content` element, parsed as a browser would. */
async function articleBody(article: string): Promise<string> {
  const JSDOM = await realJsdom()
  const content = new JSDOM(article).window.document.querySelector('.blog-content')
  if (!content) throw new Error('no .blog-content')
  return content.innerHTML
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

async function served(
  contentType: keyof typeof BODIES,
  content: string = BODIES[contentType]
): Promise<string> {
  mocks.findFirst.mockResolvedValue(row(content, contentType))
  const tree = await BlogPostPage({ params: Promise.resolve({ slug: 'p1' }) })
  const html = renderToStaticMarkup(tree)
  const open = html.indexOf('<div class="blog-content')
  if (open === -1) throw new Error('rendered page has no .blog-content')
  return html.slice(open)
}

describe('the served /blog/[slug] HTML (server render, no jsdom)', () => {
  beforeEach(() => {
    mocks.findFirst.mockReset()
    mocks.logError.mockReset()
  })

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
    expect(article).toContain('<h2 id="user-content-body-title">Body title</h2>')
    expect(article).not.toContain('<h1>Body title</h1>')
    expect(article).toContain(`${TABLE_WRAPPER}<tbody><tr><td>1</td></tr></tbody></table></div>`)
    expect(article).toContain('<pre tabindex="0">p</pre>')
  })

  it('a hostile HTML body is served sanitized on a hard load', async () => {
    const body = await articleBody(await served('HTML', HOSTILE_HTML))
    expect(await activeIn(body), body).toEqual([])
    for (const raw of [
      '<script',
      'onerror',
      'onclick',
      'javascript:',
      'data:image',
      '<iframe',
      '<svg',
      '<math',
      '<form',
      '<input',
      '<button',
      '<object',
      '<embed',
      '<style',
      '<noscript',
      'srcdoc',
      '__next_f',
      'mobile-menu',
      'inset-0',
    ]) {
      expect(body, raw).not.toContain(raw)
    }
    // Legitimate content stays, with the policy's rewrites.
    expect(body).toContain('<h2 id="user-content-pricing">Pricing</h2>')
    expect(body).toContain('<a href="#user-content-pricing">Jump</a>')
    expect(body).toContain(
      '<a href="https://e.example/" target="_blank" rel="noopener noreferrer">ext</a>'
    )
    expect(body).toContain('<img src="x">')
    expect(body).toContain('<p>clobber</p>')
    expect(body).toContain(TABLE_WRAPPER)
  })

  it('a body too deep to sanitize is served empty and reported, never raw', async () => {
    const deep = `${'<div>'.repeat(20_000)}<img src=x onerror=alert(1)>`
    const body = await articleBody(await served('HTML', deep))
    expect(body).toBe('<div></div>')
    expect(mocks.logError).toHaveBeenCalledWith(
      'Blog body part could not be sanitized; served empty',
      expect.any(RangeError)
    )
  })

  it('a hostile MARKDOWN body is served sanitized on a hard load', async () => {
    const body = await articleBody(await served('MARKDOWN', `## Heading\n\n${HOSTILE_HTML}`))
    expect(await activeIn(body), body).toEqual([])
    expect(body).toContain('<h3>Heading</h3>')
    expect(body).toContain('<p>clobber</p>')
    expect(body).toContain(TABLE_WRAPPER)
    // Markdown parts keep slug ids too (inline policy), served prefixed.
    expect(body).toContain('<h3 id="user-content-pricing">Pricing</h3>')
    expect(body).not.toContain('__next_f')
  })

  describe('table of contents', () => {
    type Node = DefaultTreeAdapterTypes.Node
    type Element = DefaultTreeAdapterTypes.Element
    const isEl = (n: Node): n is Element => 'tagName' in n
    const attr = (el: Element, name: string) => el.attrs.find((a) => a.name === name)?.value
    const find = (root: Node, test: (el: Element) => boolean): Element[] => {
      const out: Element[] = []
      const walk = (n: Node) => {
        if (isEl(n) && test(n)) out.push(n)
        if ('childNodes' in n) for (const c of n.childNodes) walk(c)
      }
      walk(root)
      return out
    }
    const text = (n: Node): string =>
      n.nodeName === '#text'
        ? (n as DefaultTreeAdapterTypes.TextNode).value
        : 'childNodes' in n
          ? n.childNodes.map(text).join('')
          : ''

    async function page(content: string): Promise<{ html: string; doc: Node }> {
      mocks.findFirst.mockResolvedValue(row(content, 'MARKDOWN'))
      const tree = await BlogPostPage({ params: Promise.resolve({ slug: 'p1' }) })
      const html = renderToStaticMarkup(tree)
      return { html, doc: parse(html) }
    }

    const FOUR = [
      '## Pricing & Plans',
      '## FAQ',
      '## FAQ',
      '## <img src=x onerror=alert(1)>Setup',
      '## [Docs](javascript:alert(1))',
    ]
      .map((h) => `${h}\n\nbody`)
      .join('\n\n')

    it('lists the served H2 ids in order in both lists, with nothing active', async () => {
      const { html, doc } = await page(`# A Post\n\nIntro\n\n${FOUR}`)
      expect(html).toContain('id="post-toc-label"')
      const ids = find(doc, (el) => el.tagName === 'h2' && !!attr(el, 'id')).map((el) =>
        attr(el, 'id')
      )
      expect(ids.slice(0, 3)).toEqual([
        'user-content-pricing-plans',
        'user-content-faq',
        'user-content-faq-2',
      ])
      const navs = find(
        doc,
        (el) => el.tagName === 'nav' && attr(el, 'aria-label') === 'Table of contents'
      )
      const desktop = find(doc, (el) => attr(el, 'aria-labelledby') === 'post-toc-label')
      expect(navs).toHaveLength(1)
      expect(desktop).toHaveLength(1)
      for (const nav of [navs[0] as Element, desktop[0] as Element]) {
        const links = find(nav, (el) => el.tagName === 'a')
        expect(links.map((a) => attr(a, 'href'))).toEqual(ids.map((id) => `#${id}`))
        expect(find(nav, (el) => el.tagName === 'img')).toEqual([])
        expect(text(nav)).not.toContain('<img')
      }
      expect(find(desktop[0] as Element, (el) => el.tagName === 'a').map(text)[0]).toBe(
        'Pricing & Plans'
      )
      const toc = html.slice(
        html.indexOf('id="post-toc-label"'),
        html.indexOf('<div class="blog-content')
      )
      expect(toc).not.toContain('onerror')
      expect(toc).not.toContain('javascript:')
      expect(html).not.toContain('aria-current')
      expect(find(doc, (el) => el.tagName === 'details')).toHaveLength(1)
    })

    it('shows no table of contents at 3 headings', async () => {
      const { html } = await page('# A Post\n\n## One\n\nx\n\n## Two\n\nx\n\n## Three\n\nx')
      expect(html).not.toContain('post-toc-label')
      expect(html).not.toContain('<details')
    })
  })
})
