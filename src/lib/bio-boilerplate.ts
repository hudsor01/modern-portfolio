/**
 * Author-bio detector used by the excerpt and meta resolvers
 * (`blog-excerpt.ts`), which hand it plain, entity-decoded text. Imports only
 * the import-free `sentence-boundary.ts`.
 */
import { firstSentence } from './sentence-boundary'

const BOILERPLATE_SCAN_LENGTH = 400
const BIO_MENTION_SCAN = 160
const BIO_OPENER = /^I (spent|served|worked)\b.{0,80}\b(Army National Guard|National Guard|Iraq)\b/i
const BIO_MENTION = /Texas Army National Guard|deployment to Iraq/i
// The career summary the pipeline also opens with: a first sentence whose
// subject is the author, stating a career tenure ("I've spent <n> years at
// <employer>", "I have worked in RevOps for <n> years", "When I was at
// <employer>, I managed … for <n> years"). The author must open the sentence:
// "Most teams I work with have run it for <n> years", "For <n> years I
// believed…", "Type I errors…" and "I/O limits…" are topical, not a bio. Only
// the first (abbreviation-aware) sentence counts, so a tenure aside later in a
// real paragraph is kept.
const CAREER_SUBJECT =
  /^(?:When I was (?:at|with) [^!?]{1,60}?,?\s+)?I(?:['’]ve|\s+have)?\s+(?:spent|worked|been|managed|led|served)\b/i
const TENURE_COUNT =
  '(?:\\d+(?:\\+|-plus)?|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty)(?:-plus)?)\\s+years'
const TENURE = new RegExp(
  `\\b(?:spent|for|over|across)\\s+(?:(?:nearly|almost|about|roughly|close to|more than|over|well over)\\s+)?(?:the\\s+(?:last|past|better part of the)\\s+)?(?:${TENURE_COUNT}|(?:a|two) decades?)\\b`,
  'i'
)
// Leading non-letters (quotes, dashes, leftover markers) and any entity left
// after the resolvers' single decode (`&amp;nbsp;` decodes to the literal
// `&nbsp;`), dropped before the opener test so they cannot hide it.
const LEADING_MARKUP = /^(?:&(?:#\d+|#x[\da-f]+|[a-z]+);|[^\p{L}])+/iu

/** True when the text is empty or opens with the author-bio or career-summary boilerplate. */
export function isBioBoilerplate(text: string | null | undefined): boolean {
  const trimmed = (text ?? '').trim()
  if (trimmed === '') return true
  const head = trimmed.replace(LEADING_MARKUP, '').slice(0, BOILERPLATE_SCAN_LENGTH)
  if (BIO_OPENER.test(head)) return true
  if (BIO_MENTION.test(head.slice(0, BIO_MENTION_SCAN))) return true
  return opensWithCareerTenure(head)
}

function opensWithCareerTenure(head: string): boolean {
  if (!CAREER_SUBJECT.test(head)) return false
  return TENURE.test(firstSentence(head))
}
