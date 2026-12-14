import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import {
  CARD_POINTS,
  cardHeadings,
  cardHitProblems,
  cardHoverProblems,
  cardStructureProblems,
  cardStyleProblems,
  scrollToCardPoint,
} from './_helpers/card-links'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { PROJECT_COUNT } from './_helpers/project-slugs'
import { getOnly, settlePage, settleTransitions } from './_helpers/settle'
import { sitemapPaths, sitemapPostPaths } from './_helpers/sitemap'
import { resolveColor } from './_helpers/style-probes'

/**
 * Phase 47 card link contract (D-01, D-05, D-06, D-07, D-10): on every card type each card
 * holds exactly one link, the `a[data-card-link]` inside its heading, named by the heading
 * text and stretched over the card. Project cards run DB-less; blog index, category and
 * related-reading cards need posts and skip with NEEDS_DATABASE (they run in CI against
 * ci-e2e). Post pages are only ever GET-visited: `getOnly` aborts the ViewBeacon POST, and
 * discovery reads /sitemap.xml, never the blog API.
 */

const DESKTOP = { width: 1440, height: 900 }
const PRIMARY_40 = 'color-mix(in oklab, var(--color-primary) 40%, transparent)'

interface CardSite {
  name: string
  /** Route to open; the DB sites find theirs from the sitemap. */
  route: (request: APIRequestContext, page: Page) => Promise<string>
  /** Document-level selector of the card roots. */
  cards: string
  eventName: string
  /** `data-track-location` of the link (null: none is set). */
  location: string | null
  expected?: number
  /** Cards on this site have a cover image that scales on hover. */
  cover: boolean
  needsDatabase: boolean
  /** Run the click-anywhere and tracking tests here too. */
  interact: boolean
}

const staticRoute = (path: string) => async () => path

const PROJECT_CARDS = 'main [data-slot="card"]:has(a[data-card-link][href^="/projects/"])'
const BLOG_CARDS = 'main [data-slot="card"]:has(a[data-card-link][href^="/blog/"])'
const RELATED_CARDS =
  'aside[aria-labelledby="related-posts-heading"] [data-slot="card"]:has(a[data-card-link])'

/** Opens each sorted post (max 10) until one shows related-reading cards. */
async function firstPostWithRelated(request: APIRequestContext, page: Page): Promise<string> {
  const posts = (await sitemapPostPaths(request)).sort().slice(0, 10)
  for (const path of posts) {
    await page.goto(path)
    if ((await page.locator(RELATED_CARDS).count()) > 0) return path
  }
  throw new Error(`none of the first ${posts.length} posts renders related-reading cards`)
}

const SITES: CardSite[] = [
  {
    name: 'home project cards',
    route: staticRoute('/'),
    cards: PROJECT_CARDS,
    eventName: 'Project Click',
    location: null,
    expected: 4,
    cover: false,
    needsDatabase: false,
    interact: false,
  },
  {
    name: 'projects page cards',
    route: staticRoute('/projects'),
    cards: PROJECT_CARDS,
    eventName: 'Project Click',
    location: null,
    expected: PROJECT_COUNT,
    cover: false,
    needsDatabase: false,
    interact: true,
  },
  {
    name: 'blog index cards',
    route: staticRoute('/blog'),
    cards: BLOG_CARDS,
    eventName: 'Post Click',
    location: 'blog-index',
    cover: true,
    needsDatabase: true,
    interact: true,
  },
  {
    name: 'category cards',
    route: async (request) => {
      const category = (await sitemapPaths(request)).filter((p) => /^\/blog\/category\/[^/]+$/.test(p)).sort()[0]
      if (!category) throw new Error('the sitemap lists no category page')
      return category
    },
    cards: BLOG_CARDS,
    eventName: 'Post Click',
    location: 'blog-category',
    cover: true,
    needsDatabase: true,
    interact: true,
  },
  {
    name: 'related-reading cards',
    route: firstPostWithRelated,
    cards: RELATED_CARDS,
    eventName: 'Post Click',
    location: 'blog-related',
    cover: false,
    needsDatabase: true,
    interact: true,
  },
]

async function openSite(page: Page, request: APIRequestContext, site: CardSite): Promise<string> {
  await getOnly(page)
  await page.setViewportSize(DESKTOP)
  const route = await site.route(request, page)
  await page.goto(route)
  await page.waitForLoadState('networkidle')
  await expect(page.locator(site.cards).first()).toBeVisible()
  await settlePage(page)
  return route
}

async function skipWithoutDatabase(request: APIRequestContext, site: CardSite): Promise<void> {
  if (site.needsDatabase) test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
}

test.describe.configure({ mode: 'parallel' })

test.describe('card links: structure, names, geometry', () => {
  for (const site of SITES) {
    test(`${site.name}: one named link per card, unchanged rendering`, async ({ page, request }, testInfo) => {
      await skipWithoutDatabase(request, site)
      await openSite(page, request, site)
      const cards = page.locator(site.cards)
      const count = await cards.count()
      console.log(`card-links: ${site.name}: ${count} cards checked`)
      if (site.expected) expect(count).toBe(site.expected)
      expect(count).toBeGreaterThan(0)

      expect(await cardStructureProblems(page, site.cards)).toEqual([])
      expect(await cardStyleProblems(page, site.cards)).toEqual([])

      // The link is the card's accessible name: exactly one link per heading text, inside the card.
      const headings = await cardHeadings(page, site.cards)
      for (const [i, heading] of headings.entries()) {
        const named = page.locator('main').getByRole('link', { name: heading, exact: true })
        await expect(named, `link named "${heading}"`).toHaveCount(1)
        await expect(named).toHaveAttribute('data-card-link', '')
        expect(await cards.nth(i).locator('a[data-card-link]').count()).toBe(1)
      }

      // Project cards: the link is described by the preview, which carries role="img".
      if (site.eventName === 'Project Click') {
        for (let i = 0; i < count; i += 1) {
          const described = await cards.nth(i).locator('a[data-card-link]').getAttribute('aria-describedby')
          if (described === null) continue
          expect(await page.locator(`[id="${described}"][role="img"]`).count(), `preview ${described}`).toBe(1)
        }
      }

      expect(await cardHitProblems(page, cards.first())).toEqual([])
      const featured = cards.filter({ has: page.locator('[data-slot="featured-badge"]') })
      if ((await featured.count()) > 0) expect(await cardHitProblems(page, featured.first())).toEqual([])

      // (hover: hover) is false on the touch device, so hover utilities never apply there.
      if (testInfo.project.name !== 'mobile-chrome') {
        const covered = site.cover ? cards.filter({ has: page.locator('img') }) : cards
        const target = site.cover && (await covered.count()) === 0 ? cards.first() : covered.first()
        const hasCover = site.cover && (await covered.count()) > 0
        expect(
          await cardHoverProblems(page, target, await resolveColor(page, PRIMARY_40), hasCover),
        ).toEqual([])
      }
    })
  }
})

/** Click each point of the first card and require a navigation to its href. */
async function expectClickNavigates(page: Page, route: string, cards: string): Promise<void> {
  for (const point of CARD_POINTS) {
    await page.goto(route)
    await page.waitForLoadState('networkidle')
    const card = page.locator(cards).first()
    const href = await card.locator('a[data-card-link]').getAttribute('href')
    expect(href).toMatch(/^\//)
    const { x, y } = await scrollToCardPoint(card, point)
    await page.mouse.move(0, 0)
    await settleTransitions(page)
    await page.mouse.click(x, y)
    await page.waitForURL((url) => url.pathname === href, { waitUntil: 'commit' })
  }
}

test.describe('card links: click anywhere navigates', () => {
  for (const site of SITES.filter((s) => s.interact)) {
    test(`${site.name}: a click at either corner or the centre follows the link`, async ({ page, request }) => {
      await skipWithoutDatabase(request, site)
      const route = await openSite(page, request, site)
      await expectClickNavigates(page, route, site.cards)
    })
  }

  test('projects page: a modifier click opens the card in a new page', async ({ page, request }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-chrome', 'no modifier keys on the touch device')
    const site = SITES[1] as CardSite
    await openSite(page, request, site)
    const card = page.locator(site.cards).first()
    const href = await card.locator('a[data-card-link]').getAttribute('href')
    const { x, y } = await scrollToCardPoint(card, 'centre')
    const opened = page.context().waitForEvent('page')
    await page.mouse.move(x, y)
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(x, y)
    await page.keyboard.up('ControlOrMeta')
    const popup = await opened
    await popup.waitForURL((url) => url.pathname === href, { waitUntil: 'commit' })
    await popup.close()
  })

  test('projects page: Tab visits one stop per card', async ({ page, request }, testInfo) => {
    test.skip(testInfo.project.name === 'webkit', "WebKit's Tab skips links; focus-states covers it with focus()")
    const site = SITES[1] as CardSite
    await openSite(page, request, site)
    const search = page.getByRole('textbox', { name: 'Search projects' })
    await expect(search).toBeEnabled()
    const hrefs = await page.locator(site.cards).evaluateAll((cards) =>
      cards.map((c) => c.querySelector('a[data-card-link]')?.getAttribute('href') ?? ''),
    )
    await search.focus()
    const stops: string[] = []
    // Stop once every card has been visited: past the footer Firefox wraps around and revisits the first cards.
    for (let presses = 0; presses < 40 && stops.length < hrefs.length; presses += 1) {
      await page.keyboard.press('Tab')
      const stop = await page.evaluate(() => {
        const el = document.activeElement
        if (!el?.closest('[data-slot="card"]:has(a[data-card-link])')) return ''
        return el.matches('a[data-card-link]') ? (el.getAttribute('href') ?? '') : `non-link ${el.tagName}`
      })
      if (stop) stops.push(stop)
    }
    expect(stops).toEqual(hrefs)
  })
})

// /projects has its own walk above (it enters from the search field); this covers the blog sites.
for (const site of SITES.filter((s) => s.interact && s.needsDatabase)) {
  test.describe(`card links: Tab walk, ${site.name}`, () => {
    test('Tab visits one stop per card, on the card link', async ({ page, request }, testInfo) => {
      test.skip(testInfo.project.name === 'webkit', "WebKit's Tab skips links; focus-states covers it with focus()")
      await skipWithoutDatabase(request, site)
      await openSite(page, request, site)
      const hrefs = await page.locator(site.cards).evaluateAll((cards) =>
        cards.map((c) => c.querySelector('a[data-card-link]')?.getAttribute('href') ?? ''),
      )
      expect(hrefs.length).toBeGreaterThan(0)
      // Start on the first card's link, then every Tab must land on the next card's link: a second
      // focusable element inside a card would repeat an href, and a stop outside the cards would differ.
      await page.locator(site.cards).first().locator('a[data-card-link]').focus()
      const stops: string[] = []
      const stopOf = () =>
        page.evaluate(() => {
          const el = document.activeElement
          if (!el?.closest('[data-slot="card"]:has(a[data-card-link])')) return `outside: ${el?.tagName}`
          return el.matches('a[data-card-link]') ? (el.getAttribute('href') ?? '') : `non-link ${el.tagName}`
        })
      stops.push(await stopOf())
      for (let i = 1; i < hrefs.length; i += 1) {
        await page.keyboard.press('Tab')
        stops.push(await stopOf())
      }
      expect(stops).toEqual(hrefs)
    })
  })
}

/**
 * Records each click's `[data-track]` hosts the way `trackedEvent` finds them, and stubs
 * `window.va` (the Vercel Analytics queue `track()` writes to, which `initQueue` keeps when
 * it is already defined) so the real TrackClicks handler's calls are counted per click.
 */
async function recordClicks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const clicks: unknown[] = []
    const events: unknown[][] = []
    const w = window as unknown as { __clicks: unknown[]; __events: unknown[][]; va: (...args: unknown[]) => void }
    w.__clicks = clicks
    w.__events = events
    w.va = (...args: unknown[]) => {
      if (args[0] === 'event') events.push(args)
    }
    window.addEventListener(
      'click',
      (event) => {
        const hosts: Element[] = []
        for (let n = event.target as Element | null; n; n = n.parentElement)
          if (n.hasAttribute?.('data-track')) hosts.push(n)
        const host = (event.target as Element).closest('[data-track]')
        clicks.push({
          hosts: hosts.length,
          name: host?.getAttribute('data-track') ?? null,
          location: host?.getAttribute('data-track-location') ?? null,
          href: host?.getAttribute('href') ?? null,
        })
        // Capture phase, before Next's Link handler: it skips navigation when defaultPrevented.
        event.preventDefault()
      },
      true,
    )
  })
}

test.describe('card links: tracking', () => {
  for (const site of SITES.filter((s) => s.interact)) {
    test(`${site.name}: a click anywhere yields one tracked host and one tracker call with the card's event`, async ({
      page,
      request,
    }) => {
      await skipWithoutDatabase(request, site)
      await recordClicks(page)
      await openSite(page, request, site)
      const card = page.locator(site.cards).first()
      const href = await card.locator('a[data-card-link]').getAttribute('href')
      // A post page also sends `Post Read` (read-complete.tsx) once the reader scrolls past the
      // article end, which reaching the related-reading cards does. It is the page's event, not
      // the card's, so it is set aside here; any other extra or misnamed call still fails.
      const read = () =>
        page.evaluate(() => {
          const w = window as unknown as { __clicks: unknown[]; __events: unknown[][] }
          const pageEvent = (e: unknown[]) => (e[1] as { name?: string } | undefined)?.name === 'Post Read'
          return { clicks: w.__clicks, events: w.__events.filter((e) => !pageEvent(e)) }
        })
      for (const point of CARD_POINTS) {
        const before = (await read()).events.length
        const { x, y } = await scrollToCardPoint(card, point)
        await page.mouse.click(x, y)
        // One real tracker call per click: a double-registered handler would add a second.
        const after = (await read()).events
        expect(after.length - before, `tracker calls for a click at ${point}`).toBe(1)
      }
      const { clicks, events } = await read()
      expect(clicks).toEqual(
        CARD_POINTS.map(() => ({ hosts: 1, name: site.eventName, location: site.location, href })),
      )
      const data = { ...(site.location ? { location: site.location } : {}), target: href }
      expect(events).toEqual(CARD_POINTS.map(() => ['event', { name: site.eventName, data, options: undefined }]))
    })
  }
})

const PROBE = '/__card-links-probe'

interface ShippedClasses {
  card: string
  heading: string
  link: string
}

async function shippedClasses(page: Page): Promise<ShippedClasses> {
  await page.goto('/projects')
  const card = page.locator(PROJECT_CARDS).first()
  return {
    card: (await card.getAttribute('class')) ?? '',
    heading: (await card.locator('h3').first().getAttribute('class')) ?? '',
    link: (await card.locator('a[data-card-link]').first().getAttribute('class')) ?? '',
  }
}

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/** A script-free document with the production stylesheets of `/` and fixture cards built from the shipped class strings. */
async function routeProbe(page: Page, cases: Record<string, (c: ShippedClasses) => string>): Promise<void> {
  const classes = await shippedClasses(page)
  const home = await page.request.get('/')
  expect(home.ok(), 'GET / for its stylesheets').toBe(true)
  const sheets: string[] = []
  for (const [tag] of (await home.text()).matchAll(/<link\b[^>]*>/gi)) {
    const rel = /\brel="([^"]*)"/i.exec(tag)?.[1] ?? ''
    const href = /\bhref="([^"]*)"/i.exec(tag)?.[1]
    if (href && rel.split(/\s+/).includes('stylesheet')) sheets.push(href.replace(/&amp;/g, '&'))
  }
  expect(sheets.length, 'stylesheets linked by /').toBeGreaterThan(0)
  await page.route(
    (url) => url.pathname === PROBE,
    (route) => {
      const build = cases[new URL(route.request().url()).searchParams.get('case') ?? '']
      return route.fulfill({
        status: build ? 200 : 404,
        contentType: 'text/html; charset=utf-8',
        body:
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Card probe</title>' +
          sheets.map((href) => `<link rel="stylesheet" href="${escapeAttr(href)}">`).join('') +
          `</head><body><main id="main-content" style="padding:24px"><div style="width:360px">${build ? build(classes) : ''}</div></main></body></html>`,
      })
    },
  )
}

interface FixtureOptions {
  href: string
  cardClass: string
  linkAttrs?: string
  after?: string
  c: ShippedClasses
}

function fixtureCard({ href, cardClass, linkAttrs = '', after = '', c }: FixtureOptions): string {
  return (
    `<article data-slot="card" class="${escapeAttr(cardClass)}">` +
    `<h3 class="${escapeAttr(c.heading)}"><a data-card-link="" href="${href}" class="${escapeAttr(c.link)}"${linkAttrs}>Fixture ${href}</a></h3>` +
    `<p>Body copy</p>${after}</article>`
  )
}

const withoutRelative = (cardClass: string) =>
  cardClass
    .split(/\s+/)
    .filter((token) => token !== 'relative')
    .join(' ')

test.describe('card links: seeded negatives', () => {
  const FIXTURE_CARDS = '[data-slot="card"]'

  test.beforeEach(async ({ page }) => {
    await getOnly(page)
    await page.setViewportSize(DESKTOP)
    await routeProbe(page, {
      ok: (c) => fixtureCard({ href: '/fixture/ok', cardClass: c.card, c }),
      norelative: (c) =>
        fixtureCard({ href: '/fixture/ok', cardClass: c.card, c }) +
        fixtureCard({ href: '/fixture/norelative', cardClass: withoutRelative(c.card), c }),
      second: (c) =>
        fixtureCard({
          href: '/fixture/second',
          cardClass: c.card,
          after: '<a href="/elsewhere">Elsewhere</a>',
          c,
        }),
      aria: (c) =>
        fixtureCard({ href: '/fixture/aria', cardClass: c.card, linkAttrs: ' aria-label="Read more"', c }),
    })
  })

  test('a well-formed fixture card is clean (the helpers can pass)', async ({ page }) => {
    await page.goto(`${PROBE}?case=ok`)
    expect(await page.locator('script').count()).toBe(0)
    await settleTransitions(page)
    expect(await cardStructureProblems(page, FIXTURE_CARDS)).toEqual([])
    expect(await cardHitProblems(page, page.locator(FIXTURE_CARDS).first())).toEqual([])
  })

  test('a card without relative lets its overlay escape', async ({ page }) => {
    await page.goto(`${PROBE}?case=norelative`)
    await settleTransitions(page)
    const structure = await cardStructureProblems(page, FIXTURE_CARDS)
    expect(structure.some((p) => p.startsWith('/fixture/norelative:') && p.includes('position: relative'))).toBe(true)
    expect(structure.some((p) => p.startsWith('/fixture/ok:'))).toBe(false)
    // The broken card itself: its escaped overlay shows just outside the card.
    const broken: Locator = page.locator(FIXTURE_CARDS).last()
    const hit = await cardHitProblems(page, broken)
    expect(hit.some((p) => p.startsWith('/fixture/norelative') && p.includes('outside'))).toBe(true)
    // And its neighbour, which the escaped overlay paints over.
    expect((await cardHitProblems(page, page.locator(FIXTURE_CARDS).first())).length).toBeGreaterThan(0)
  })

  test('a card with a second link is reported', async ({ page }) => {
    await page.goto(`${PROBE}?case=second`)
    const structure = await cardStructureProblems(page, FIXTURE_CARDS)
    expect(structure.some((p) => p.startsWith('/fixture/second:') && p.includes('2 links'))).toBe(true)
  })

  test('a link whose aria-label differs from the heading is reported', async ({ page }) => {
    await page.goto(`${PROBE}?case=aria`)
    const structure = await cardStructureProblems(page, FIXTURE_CARDS)
    expect(structure.some((p) => p.startsWith('/fixture/aria:') && p.includes('aria-label'))).toBe(true)
  })
})
