import { expect, type Locator, type Page } from '@playwright/test'
import { isBioBoilerplate } from '../../src/lib/bio-boilerplate'

/**
 * The post cards on a blog listing, as their title links: since Phase 47 each
 * card has exactly one link to `/blog/<slug>` (`a[data-card-link]`, inside the
 * `<h2>`), stretched over the card (src/app/blog/_components/blog-list.tsx).
 * Use `postCardRoot` to read the chip, heading, excerpt, date or cover.
 *
 * A bare `a[href*="/blog/"]` is not a substitute. It also matches the footer's
 * hard-coded post and category links (src/components/layout/footer.tsx), so
 * with no database it walked tests onto pages that error, and they still
 * passed because their assertions sat behind `if (await link.isVisible())`.
 */
export function postCards(page: Page): Locator {
  return page.locator('main a[data-card-link][href^="/blog/"]')
}

/**
 * The card that holds a post's title link: it carries the chip, heading,
 * excerpt, date and cover; the link holds only the title.
 */
export function postCardRoot(link: Locator): Locator {
  return link.locator('xpath=ancestor::*[@data-slot="card"][1]')
}

/**
 * Loads the blog index, waits for it to settle and returns the `href` of the
 * first element `link` matches (null when none has one). The caller supplies
 * the locator, so each spec keeps its own idea of "a post link" and its own
 * assertion on the href.
 */
export async function blogIndexLinkHref(page: Page, link: Locator): Promise<string | null> {
  await page.goto('/blog')
  await page.waitForLoadState('networkidle')
  return link.first().getAttribute('href')
}

/**
 * Opens the blog index (waiting for `waitUntil`) and returns the first post's href,
 * asserting it is a post path.
 */
export async function firstPostHref(
  page: Page,
  waitUntil: 'load' | 'networkidle' = 'load',
): Promise<string> {
  await page.goto('/blog')
  await page.waitForLoadState(waitUntil)
  const href = (await postCards(page).first().getAttribute('href')) ?? ''
  expect(href).toMatch(/^\/blog\/[^/]+$/)
  return href
}

/**
 * The card texts of the production author-bio openers: the crm and cohort
 * stored metas and the multi-threading meta. A literal oracle next to the
 * rule-based one, so a rule change cannot silently let them back in.
 */
export const BIO_CARD_LITERALS =
  /Texas Army National Guard|I have over 10\+ years|lens of a soldier|Over eight years at Thryv/

/**
 * The excerpts of the cards that open with the author bio, judged by the same
 * rule the site applies (`isBioBoilerplate`; card text is already plain). An
 * empty excerpt is skipped: `isBioBoilerplate('')` is true by design, but a
 * card with no excerpt is a post with no derivable lead, not a bio opener.
 */
export async function bioCardExcerpts(cardRoots: Locator): Promise<string[]> {
  const texts = await cardRoots.locator('[data-slot="card-description"]').allTextContents()
  return texts.map((text) => text.trim()).filter((text) => text !== '' && isBioBoilerplate(text))
}
