import { test, expect, type Locator, type Page } from '@playwright/test'
import { expectNoAxeViolations } from './_helpers/axe'
import { BIO_CARD_LITERALS, bioCardExcerpts, postCardRoot, postCards } from './_helpers/blog'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { sitemapPaths } from './_helpers/sitemap'

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Loads /blog and returns its first post card with that card's href. Needs a database. */
async function firstPostCard(page: Page): Promise<{ card: Locator; href: string }> {
  await page.goto('/blog')
  await page.waitForLoadState('networkidle')

  const card = postCards(page).first()
  const href = (await card.getAttribute('href')) ?? ''
  return { card, href }
}

/** Opens the first post card on /blog and returns its href. Needs a database. */
async function openFirstPost(page: Page): Promise<string> {
  const { card, href } = await firstPostCard(page)
  expect(href).toMatch(/^\/blog\/[^/]+$/)

  await card.click()
  await page.waitForLoadState('networkidle')
  await expect(page).toHaveURL(new RegExp(`${escapeRegExp(href)}$`))
  return href
}

/** Rendered cover keys: at least one, and no two cards share a cover. */
function expectDistinctCovers(keys: string[]): void {
  expect(keys.length).toBeGreaterThan(0)
  expect(new Set(keys).size, keys.join('\n')).toBe(keys.length)
}

/**
 * Blog Browsing and Reading E2E Tests
 *
 * Tests the complete blog user journey:
 * - Blog listing page
 * - Category filtering
 * - Blog post reading
 * - Navigation between posts
 */

test.describe('Blog Listing Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/blog')
    await page.waitForLoadState('networkidle')
  })

  test('displays blog page with proper heading', async ({ page }) => {
    // Verify page has main content
    await expect(page.locator('main')).toBeVisible()

    // Target the page H1 specifically. The earlier `getByText(/blog/i).first()`
    // matched any element containing the word — on mobile viewports it picked
    // up a hidden navigation/menu element with the word "blog" in it.
    const heading = page.getByRole('heading', { level: 1 })
    await expect(heading).toBeVisible()
    await expect(heading).toContainText(/blog|insights|articles/i)
  })

  test('displays blog posts or empty state', async ({ page }) => {
    // With a database the grid shows post cards; without one getBlogPosts
    // returns [] and BlogList renders its empty state.
    const emptyState = page.getByText('No posts found matching your filters.')
    await expect(postCards(page).first().or(emptyState)).toBeVisible()
  })

  test('blog posts are clickable links', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const cards = postCards(page)
    await expect(cards.first()).toBeVisible()

    const hrefs = await cards.evaluateAll((links) => links.map((a) => a.getAttribute('href')))
    for (const href of hrefs) expect(href).toMatch(/^\/blog\/[^/]+$/)
  })

  test('shows the category filter', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    // BlogTagFilter always leads with an "All" button (plus its post count).
    await expect(page.getByRole('button', { name: /^All\b/ })).toBeVisible()
  })

  test('category filter buttons expose aria-pressed and flip on click', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const allButton = page.getByRole('button', { name: /^All\b/ })
    await expect(allButton).toHaveAttribute('aria-pressed', 'true')

    const second = allButton.locator('xpath=..').getByRole('button').nth(1)
    await expect(second).toHaveAttribute('aria-pressed', 'false')
    await second.click()
    await expect(second).toHaveAttribute('aria-pressed', 'true')
    await expect(allButton).toHaveAttribute('aria-pressed', 'false')
  })

  test('post cards show a title and publish date', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const card = postCardRoot(postCards(page).first())
    await expect(card.getByRole('heading', { level: 2 })).not.toBeEmpty()
    await expect(card.locator('time')).not.toBeEmpty()
  })

  test('passes accessibility audit', async ({ page }) => {
    await expectNoAxeViolations(page, ['.blur-3xl'])
  })
})

test.describe('Blog search (server-side full text)', () => {
  const cards = (page: import('@playwright/test').Page) =>
    page.locator('main [data-slot="card"]:has(a[data-card-link][href^="/blog/"])')
  // The card heading is CardTitle, which is polymorphic — assert on its stable
  // data-slot rather than a tag name, so a future `as=` change doesn't break this.
  const cardTitles = (page: import('@playwright/test').Page) =>
    cards(page).locator('[data-slot="card-title"]')

  test('search renders are noindex, follow; blank and absent q stay indexable (HDR-04)', async ({
    page,
  }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const canonical = 'https://richardwhudsonjr.com/blog'
    await page.goto('/blog?q=revenue')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow')
    await expect(page.locator('meta[name="googlebot"]')).toHaveCount(0)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical)
    for (const url of ['/blog?q=%20%20', '/blog']) {
      await page.goto(url)
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index, follow/)
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical)
    }
  })

  test('a body-only term returns posts the old client filter could not find', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    // "onboarding" appears in several posts' body content but in no title and
    // no excerpt. The substring filter this replaced only ever saw title and
    // excerpt — the field it needs is never shipped to the browser — so it
    // returned nothing for this query. Matching here proves the search is
    // running in Postgres against blog_posts.search_vector.
    await page.goto('/blog?q=onboarding')
    await page.waitForLoadState('networkidle')
    expect(await cards(page).count()).toBeGreaterThan(0)

    const titles = await cardTitles(page).allTextContents()
    const noneMentionItInTheTitle = titles.every((t) => !/onboarding/i.test(t))
    expect(noneMentionItInTheTitle, `titles: ${JSON.stringify(titles)}`).toBe(true)
  })

  test('tolerates a misspelling via trigram fallback', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    // 'atribution' is not a word in any post; it reaches
    // "Multi-Touch Attribution Modeling" only through word_similarity (0.769,
    // above the 0.45 threshold). The previous `%` operator compared the query
    // to the whole title and scored ~0, so this returned nothing.
    await page.goto('/blog?q=atribution')
    await page.waitForLoadState('networkidle')

    expect(await cards(page).count()).toBeGreaterThan(0)
    await expect(cardTitles(page).first()).toContainText(/attribution/i)
  })

  test('an unrelated term matches nothing and shows the empty state', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    // Guards the other direction: a 0.45 similarity threshold low enough to
    // catch typos must still reject unrelated words (measured ~0.15).
    await page.goto('/blog?q=photosynthesis')
    await page.waitForLoadState('networkidle')

    await expect(cards(page)).toHaveCount(0)
    await expect(page.getByText(/no posts found/i)).toBeVisible()
  })

  test('a repeated ?q= does not 500', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    // Next resolves a repeated key to string[], not string. The page typed the
    // param as `{ q?: string }` and called q.trim(), so this URL — trivially
    // hand-craftable, and crawlers do generate them — returned HTTP 500.
    const response = await page.goto('/blog?q=attribution&q=revenue')
    expect(response?.status()).toBe(200)
    await page.waitForLoadState('networkidle')
    // First value wins, so it behaves like ?q=attribution rather than erroring.
    expect(await cards(page).count()).toBeGreaterThan(0)
  })

  test('an overlong query is bounded, not passed through', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    const response = await page.goto(`/blog?q=${'a'.repeat(5000)}`)
    expect(response?.status()).toBe(200)
    await page.waitForLoadState('networkidle')
    await expect(cards(page)).toHaveCount(0)
  })

  test('no query renders the full index', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    // Compare totals, not visible cards: both renders are paged, so page 1 of
    // a broad search can hold as many cards as page 1 of the index.
    const resultCount = async () =>
      Number.parseInt((await page.getByTestId('blog-result-count').textContent()) ?? '', 10)

    await page.goto('/blog')
    await page.waitForLoadState('networkidle')
    const all = await resultCount()

    await page.goto('/blog?q=attribution')
    await page.waitForLoadState('networkidle')
    const filtered = await resultCount()

    expect(await cards(page).count()).toBeGreaterThan(0)
    expect(all).toBeGreaterThan(0)
    expect(filtered).toBeGreaterThan(0)
    expect(filtered).toBeLessThan(all)
  })
})

test.describe('Blog pagination', () => {
  test('every post in the sitemap is reachable from the /blog page links', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    // The index used to stop at the newest 50 posts with no way to the rest,
    // while the sitemap listed every published post.
    const sitemap = await (await page.request.get('/sitemap.xml')).text()
    const sitemapPosts = [...sitemap.matchAll(/<loc>[^<]*?(\/blog\/(?!category\/)[^<]+)<\/loc>/g)]
      .map((m) => m[1])
      .filter((path): path is string => Boolean(path))
    expect(sitemapPosts.length).toBeGreaterThan(0)

    const listed = new Set<string>()
    let url: string | null = '/blog'
    for (let guard = 0; url && guard < 50; guard++) {
      await page.goto(url)
      await page.waitForLoadState('networkidle')
      for (const href of await postCards(page).evaluateAll((links) =>
        links.map((a) => a.getAttribute('href') ?? '')
      )) {
        listed.add(href)
      }
      const next = page.getByRole('navigation', { name: 'Blog pages' }).getByRole('link', {
        name: 'Next',
      })
      url = (await next.count()) > 0 ? await next.getAttribute('href') : null
    }

    const missing = sitemapPosts.filter((path) => !listed.has(path))
    expect(missing, `in the sitemap but not reachable from /blog: ${missing.join(', ')}`).toEqual(
      []
    )
  })

  test('a page past the end is a 404', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const response = await page.request.get('/blog?page=9999')
    expect(response.status()).toBe(404)
  })

  test('non-canonical page params 308 to /blog', async ({ page }) => {
    for (const value of ['abc', '0', '-1', '1']) {
      const response = await page.request.get(`/blog?page=${value}`, { maxRedirects: 0 })
      expect(response.status(), `?page=${value}`).toBe(308)
      const target = new URL(response.headers().location ?? '', response.url())
      expect(target.pathname).toBe('/blog')
      expect(target.search).toBe('')
    }

    const kept = await page.request.get('/blog?q=pipeline&page=0', { maxRedirects: 0 })
    expect(kept.status()).toBe(308)
    const keptTarget = new URL(kept.headers().location ?? '', kept.url())
    expect(keptTarget.pathname).toBe('/blog')
    expect(keptTarget.search).toBe('?q=pipeline')
  })

  test('mixed-case and trailing-slash page params 308 to the final URL in one hop', async ({
    page,
  }) => {
    for (const [path, expected] of [
      ['/Blog?page=0', '/blog'],
      ['/blog/?page=0', '/blog'],
      ['/Blog/?page=abc&q=x', '/blog?q=x'],
    ] as const) {
      const response = await page.request.get(path, { maxRedirects: 0 })
      expect(response.status(), path).toBe(308)
      const target = new URL(response.headers().location ?? '', response.url())
      expect(`${target.pathname}${target.search}`, path).toBe(expected)
    }
  })

  test('a junk page param lands on the rendered first page', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const response = await page.goto('/blog?page=abc')
    expect(response?.status()).toBe(200)
    const url = new URL(page.url())
    expect(url.pathname).toBe('/blog')
    expect(url.search).toBe('')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})

test.describe('Blog Post Reading', () => {
  test('can navigate from listing to blog post', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await openFirstPost(page)
    await expect(page.locator('main')).toBeVisible()
  })

  test('blog post page has proper structure', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await openFirstPost(page)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('article').first()).toBeVisible()
  })

  test('blog post sidebar shows one "N reads" count', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    // The view beacon increments viewCount; abort it so this test never writes.
    await page.route('**/api/blog/*/view', (route) => route.abort())
    await openFirstPost(page)
    const reads = page.locator('aside [data-post-reads]')
    await expect(reads).toHaveCount(1)
    // "1 read", otherwise "N reads" (0 included): never "1 reads" or "2 read".
    await expect(reads).toHaveText(/^(1 read|(?!1 )\d[\d,]* reads)$/)
    await expect(page.locator('article header')).not.toContainText(/\bviews?\b/)
  })

  test('blog post shows the author', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await openFirstPost(page)
    // BlogPostLayout prints the author's name in the post header, falling back
    // to 'Richard Hudson' (also the seeded author) when the post has none.
    await expect(page.locator('article header').getByText('Richard Hudson', { exact: true })).toBeVisible()
  })

  test('blog post is scrollable and content loads', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await openFirstPost(page)

    // The post body is the canonical "rich content" surface. Asserting that
    // it has a meaningful body length and that the document is taller than
    // the viewport is more robust than measuring scroll-position deltas
    // (which Next.js' scroll restoration can race with after navigation).
    const isScrollable = await page.evaluate(() => {
      const docHeight = document.documentElement.scrollHeight
      const viewHeight = window.innerHeight
      return docHeight > viewHeight + 200
    })
    expect(isScrollable).toBe(true)
  })

  test('blog post has navigation back to blog listing', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await openFirstPost(page)

    await page.getByRole('link', { name: 'Back to Blog' }).click()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/blog\/?$/)
  })

  test('blog post page passes accessibility audit', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await openFirstPost(page)

    // The body mounts with a 0.5s fade-in (`animate-fade-in-up`). axe derives
    // contrast from the rendered opacity, so auditing mid-fade reported dark
    // text at 1.38:1 against the background.
    await page
      .locator('.blog-content')
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => undefined))

    await expectNoAxeViolations(page, ['.blur-3xl'])
  })
})

type ApiPost = {
  id: string
  slug: string
  categoryId?: string
  publishedAt?: string
  tags: { id: string }[]
}

/** Independent oracle for related reading: shared tags, same category, recency (nulls last), id. */
function expectedRelated(current: ApiPost, all: ApiPost[]): string[] {
  const currentTags = new Set(current.tags.map((t) => t.id))
  const keys = (p: ApiPost): [number, number, number, string] => [
    p.tags.filter((t) => currentTags.has(t.id)).length,
    current.categoryId && p.categoryId === current.categoryId ? 1 : 0,
    p.publishedAt ? Date.parse(p.publishedAt) : Number.NEGATIVE_INFINITY,
    p.id,
  ]
  return all
    .filter((p) => p.id !== current.id)
    .sort((a, b) => {
      const [sa, ca, ta, ia] = keys(a)
      const [sb, cb, tb, ib] = keys(b)
      if (sa !== sb) return sb - sa
      if (ca !== cb) return cb - ca
      if (ta !== tb) return ta < tb ? 1 : -1
      return ia === ib ? 0 : ia < ib ? 1 : -1
    })
    .slice(0, 3)
    .map((p) => p.slug)
}

test.describe('Related reading and list payload (BLOG-02, BLOG-03)', () => {
  test('anonymous /api/blog carries no post body and caps pages at 50', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const res = await page.request.get('/api/blog?limit=100')
    expect(res.status()).toBe(200)
    const text = await res.text()
    expect(text).not.toContain('"content"')
    const body = JSON.parse(text) as { data: object[]; pagination: { limit: number } }
    expect(body.pagination.limit).toBe(50)
    expect(body.data.length).toBeLessThanOrEqual(50)
    for (const item of body.data) {
      expect('content' in item).toBe(false)
      expect('searchVector' in item).toBe(false)
    }
  })

  test('related reading follows shared tags, then category, then recency', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await page.route('**/api/blog/*/view', (route) => route.abort())

    const all: ApiPost[] = []
    for (let n = 1; n <= 20; n++) {
      const res = await page.request.get(`/api/blog?limit=50&page=${n}`)
      expect(res.status()).toBe(200)
      const body = (await res.json()) as {
        data: ApiPost[]
        pagination: { hasNext: boolean }
      }
      all.push(...body.data)
      if (!body.pagination.hasNext) break
    }
    expect(all.length).toBeGreaterThan(0)

    const time = (p: ApiPost) => (p.publishedAt ? Date.parse(p.publishedAt) : Number.POSITIVE_INFINITY)
    const categoryCount = (p: ApiPost) =>
      p.categoryId ? all.filter((q) => q.categoryId === p.categoryId).length : 0
    const samples = [
      [...all].sort((a, b) => b.tags.length - a.tags.length)[0],
      [...all].sort((a, b) => time(a) - time(b))[0],
      all.find((p) => categoryCount(p) >= 2),
      all.find((p) => !p.categoryId),
    ].filter((p): p is ApiPost => p !== undefined)
    const sampled = [...new Map(samples.map((p) => [p.id, p])).values()]

    for (const post of sampled) {
      await page.goto(`/blog/${post.slug}`)
      await page.waitForLoadState('networkidle')
      const links = page.locator(
        'aside[aria-labelledby="related-posts-heading"] a[data-track-location="blog-related"]',
      )
      const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''))
      const slugs = hrefs.map((h) => h.replace(/^\/blog\//, ''))
      const expected = expectedRelated(post, all)
      expect(slugs, `related for ${post.slug}`).toEqual(expected)
      if (expected.length === 0) {
        await expect(page.locator('aside[aria-labelledby="related-posts-heading"]')).toHaveCount(0)
      }
    }
  })
})

test.describe('Blog Mobile Experience', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true })

  test('blog listing is responsive on mobile', async ({ page }) => {
    await page.goto('/blog')
    await page.waitForLoadState('networkidle')

    await expect(page.locator('main')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('blog posts are tappable on mobile', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const { card, href } = await firstPostCard(page)
    await card.tap()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(new RegExp(`${escapeRegExp(href)}$`))
  })
})

test.describe('Blog Keyboard Navigation', () => {
  test('can activate blog post link with keyboard', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    const { card, href } = await firstPostCard(page)
    await card.focus()
    await expect(card).toBeFocused()

    await page.keyboard.press('Enter')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(new RegExp(`${escapeRegExp(href)}$`))
  })
})

test.describe('Blog SEO and Meta', () => {
  test('blog listing has proper meta tags', async ({ page }) => {
    await page.goto('/blog')
    await page.waitForLoadState('networkidle')

    // Check for title
    const title = await page.title()
    expect(title.length).toBeGreaterThan(0)

    // Check for meta description
    const metaDescription = await page.locator('meta[name="description"]').getAttribute('content')
    expect(metaDescription?.length).toBeGreaterThan(0)
  })

  test('blog post has BlogPosting structured data', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await openFirstPost(page)

    const types = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((scripts) =>
        scripts.map((el) => (JSON.parse(el.textContent ?? '{}') as { '@type'?: unknown })['@type'])
      )
    expect(types).toContain('BlogPosting')
  })
})

/** No card excerpt may open with the author bio: by the site's rule and by the production literals. */
async function expectNoBioCards(cardRoots: Locator): Promise<void> {
  expect(await bioCardExcerpts(cardRoots)).toEqual([])
  await expect(cardRoots.filter({ hasText: BIO_CARD_LITERALS })).toHaveCount(0)
}

test.describe('Blog list cards (UI-07)', () => {
  /**
   * Image identity for a rendered cover: unwrap /_next/image?url=…, then use
   * host + path (the pipeline reuses one photo with different query params).
   * Generated /api/og covers are keyed by `?post=<slug>`, which is what makes them unique.
   */
  const coverKeys = (imgs: Element[]) =>
    imgs.map((img) => {
      const src = img.getAttribute('src') ?? ''
      const outer = new URL(src, location.origin)
      const inner = outer.pathname === '/_next/image' ? (outer.searchParams.get('url') ?? '') : src
      const u = new URL(inner, location.origin)
      return u.pathname === '/api/og' ? `${u.pathname}${u.search}` : `${u.host}${u.pathname}`
    })

  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'chromium-gated')
  })

  test('every card has one chip, a 3-line title clamp and a unique cover', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)

    const checkPage = async (url: string) => {
      await page.goto(url)
      const cards = postCards(page)
      const cardRoots = postCardRoot(cards)
      await expect(cards.first()).toBeVisible()
      const count = await cards.count()
      for (let i = 0; i < count; i++) {
        const card = postCardRoot(cards.nth(i))
        const chip = card.locator('span.uppercase.text-primary')
        await expect(chip).toHaveCount(1)
        expect(((await chip.textContent()) ?? '').trim().length).toBeGreaterThan(0)
        await expect(card.locator('h2')).toHaveClass(/line-clamp-3/)
      }
      expectDistinctCovers(await page.locator('main [data-slot="card"]:has(a[data-card-link]) img').evaluateAll(coverKeys))
      // No card excerpt may open with the author-bio boilerplate.
      await expectNoBioCards(cardRoots)
    }

    await checkPage('/blog')
    const next = page.locator('a[href*="page=2"]').first()
    if ((await next.count()) > 0) await checkPage('/blog?page=2')
  })

  test('category page cards have a chip and unique covers', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    // Category pages are in the sitemap only with at least one live post.
    const categoryPaths = (await sitemapPaths(page.request)).filter((p) =>
      p.startsWith('/blog/category/')
    )
    expect(categoryPaths.length).toBeGreaterThan(0)

    const checkCategoryPage = async (path: string) => {
      await page.goto(path)
      const cards = page.locator('main [data-slot="card"]:has(a[data-card-link][href^="/blog/"])')
      await expect(cards.first()).toBeVisible()
      const count = await cards.count()
      for (let i = 0; i < count; i++) {
        await expect(cards.nth(i).locator('span.uppercase.text-primary')).toHaveCount(1)
      }
      expectDistinctCovers(await cards.locator('img').evaluateAll(coverKeys))
      await expectNoBioCards(cards)
    }

    for (const path of categoryPaths) await checkCategoryPage(path)
  })

  test('bio card helper flags the production card texts and passes topical controls', async ({
    page,
  }) => {
    // No server and no database: the cards are set into a blank page.
    const PRODUCTION_CARD_TEXTS = [
      'I have over 10+ years in revenue operations and business systems. I have seen too many organizations treat their CRM like a digital junk drawer.',
      'I look at data through the lens of a soldier who learned that chaos is the default state of operations.',
      'Over eight years at Thryv, and now as a Franchise Operations Analyst at HomeVestors of America, I have seen too many deals stall because a salesperson focused…',
    ]
    // A bio sentence before a cut: the complete sentence is judged.
    const BIO_BEFORE_CUT =
      'I served in the Army for six years. Since then I have rebuilt pipelines for teams that…'
    const TOPICAL_CONTROLS = [
      // A cut can turn a topical card bio ("my deployment checklist" cut to "my
      // deployment…"), so only complete sentences are judged (PR #309 IN-04).
      'Every quarter I walk the revenue team through stage history, owner fields and my deployment…',
      'At HomeVestors, I analyze franchise performance by looking at cohorts by start month.',
      'When I was at Thryv, we rebuilt the lead routing rules in a week.',
      'My team calls this the Army method: plan, rehearse, execute.',
      'Pipeline reviews fail when they read the CRM back to the team.',
    ]
    const cardHtml = (text: string, n: number) =>
      `<div data-slot="card"><h2><a data-card-link href="/blog/t-${n}">Title ${n}</a></h2><p data-slot="card-description">${text}</p></div>`
    // The empty description is a post with no derivable lead: not a bio card.
    const texts = [...PRODUCTION_CARD_TEXTS, BIO_BEFORE_CUT, ...TOPICAL_CONTROLS, '']
    await page.setContent(`<main>${texts.map(cardHtml).join('')}</main>`)

    // The third production text is one cut sentence: the rule check leaves it to
    // the literal oracle below.
    expect(await bioCardExcerpts(postCardRoot(postCards(page)))).toEqual([
      PRODUCTION_CARD_TEXTS[0],
      PRODUCTION_CARD_TEXTS[1],
      BIO_BEFORE_CUT,
    ])
    await expect(postCardRoot(postCards(page)).filter({ hasText: BIO_CARD_LITERALS })).toHaveCount(3)
  })

  test('/api/og card is served directly as an image', async ({ request }) => {
    const res = await request.get('/api/og?page=blog')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toMatch(/^image\//)
  })
})

test.describe('Blog post layout (UI-10)', () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'chromium-gated')
  })

  test('back link sits under the header; date and reading time appear once', async ({ page }) => {
    test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
    await page.setViewportSize({ width: 1440, height: 900 })
    await openFirstPost(page)

    const backLink = page.getByRole('link', { name: 'Back to Blog' })
    const box = await backLink.boundingBox()
    expect(box).not.toBeNull()
    // The hit box's top padding (LINK_HIT_AREA) is the distance from the box to the text line.
    const hitPadTop = await backLink.evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingTop))
    // The top block is SECTION_RHYTHM.top: 112px of padding at >=1024px (was pt-24 = 84px),
    // so the link starts at ~112px: below the fixed header, and a revert to 84px fails.
    // The link's box is the 44px LINK_HIT_AREA (HDR-03), so the rhythm is read from the text line:
    // the box top plus its measured top padding.
    const lineTop = (box?.y ?? -Infinity) + hitPadTop
    const header = await page.getByRole('banner').boundingBox()
    expect(header).not.toBeNull()
    expect(lineTop).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0))
    expect(lineTop).toBeGreaterThanOrEqual(108)
    expect(lineTop).toBeLessThanOrEqual(114)

    const aside = page.locator('article aside')
    await expect(aside.getByText('Published')).toHaveCount(0)
    await expect(aside.getByText('Reading time')).toHaveCount(0)
    await expect(page.locator('article header time')).toHaveCount(1)
    await expect(page.locator('article header').getByText(/\d+ min read/)).toHaveCount(1)
  })
})
