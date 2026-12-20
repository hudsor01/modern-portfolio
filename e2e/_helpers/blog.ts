import { expect, type Locator, type Page } from '@playwright/test'
import { isBioBoilerplate } from '../../src/lib/bio-boilerplate'
import { firstSentence } from '../../src/lib/sentence-boundary'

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
 * stored metas and the multi-threading meta. The primary oracle: it does not
 * use the rule under test, so neither a rule change nor one of the rule's
 * false negatives can let them back in.
 */
export const BIO_CARD_LITERALS =
  /Texas Army National Guard|I have over 10\+ years|lens of a soldier|Over eight years at Thryv/

/**
 * The complete sentences of a card text. A resolver cut (a trailing `…`, or a
 * pipeline's hard `...`) ends mid-sentence, and the words it dropped can change
 * the verdict ("… and my deployment…" was "… and my deployment checklist …"),
 * so the cut sentence is left out. A text with no cut is returned whole.
 */
function completeSentences(text: string): string {
  if (!/(?:…|\.{3})$/.test(text)) return text
  let kept = ''
  let rest = text
  for (;;) {
    const sentence = firstSentence(rest)
    if (sentence === rest) return kept.trim()
    kept += sentence
    rest = rest.slice(sentence.length)
  }
}

/**
 * The excerpts of the cards that open with the author bio, judged by the same
 * rule the site applies (`isBioBoilerplate`; card text is already plain). It
 * uses the rule under test, so it only guards against a card that bypassed the
 * resolver; BIO_CARD_LITERALS is the independent check. Only the complete
 * sentences of a card are judged (`completeSentences`): they are a prefix of
 * the sentences the site judged on the full text, so a flagged card is a real
 * bypass and a cut cannot fail the check on valid data. A card that is one cut
 * sentence is left to BIO_CARD_LITERALS. An empty excerpt is skipped:
 * `isBioBoilerplate('')` is true by design, but a card with no excerpt is a
 * post with no derivable lead, not a bio opener.
 */
export async function bioCardExcerpts(cardRoots: Locator): Promise<string[]> {
  const texts = await cardRoots.locator('[data-slot="card-description"]').allTextContents()
  return texts
    .map((text) => text.trim())
    .filter((text) => {
      const judged = completeSentences(text)
      return judged !== '' && isBioBoilerplate(judged)
    })
}
