import { type DefaultTreeAdapterTypes, parseFragment } from 'parse5'
import { BLOG_ID_PREFIX, isSafeBlogId } from './blog-sanitize-policy'

type Node = DefaultTreeAdapterTypes.Node
type Element = DefaultTreeAdapterTypes.Element

const SLUG_MAX = 80
const FALLBACK_SLUG = 'section'

function isElement(node: Node): node is Element {
  return 'tagName' in node
}

function childrenOf(node: Node): Node[] {
  return 'childNodes' in node ? node.childNodes : []
}

function trimHyphens(s: string): string {
  return s.replace(/^-+|-+$/g, '')
}

function capSlug(s: string): string {
  return trimHyphens(s.slice(0, SLUG_MAX))
}

/** The slug of a heading's plain text; never empty, never starting with BLOG_ID_PREFIX. */
function slugOf(text: string): string {
  let slug = capSlug(
    trimHyphens(
      text
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
    )
  )
  if (!slug) slug = FALLBACK_SLUG
  if (slug.startsWith(BLOG_ID_PREFIX)) slug = capSlug(`section-${slug}`)
  return slug
}

/** Concatenated descendant text, iterative (hostile bodies nest deeply). */
function textContent(root: Element): string {
  const parts: string[] = []
  const stack: Node[] = [...root.childNodes].reverse()
  while (stack.length > 0) {
    const node = stack.pop() as Node
    if (node.nodeName === '#text') {
      parts.push((node as DefaultTreeAdapterTypes.TextNode).value)
    } else if (isElement(node) && node.tagName !== 'template') {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i] as Node)
    }
  }
  return parts.join('')
}

/** A stored id, without BLOG_ID_PREFIX, when it is one the sanitizers would keep. */
function normalizedStoredId(el: Element): string | null {
  const raw = el.attrs.find((a) => a.name === 'id')?.value
  if (raw === undefined) return null
  const bare = raw.startsWith(BLOG_ID_PREFIX) ? raw.slice(BLOG_ID_PREFIX.length) : raw
  return isSafeBlogId(bare) ? bare : null
}

interface Edit {
  start: number
  end: number
  text: string
}

/**
 * Gives every H2 of a rendered post body a unique slug id (`faq`, `faq-2`, …),
 * so the sanitizers serve it as `user-content-<slug>` and the table of contents
 * can link to it.
 *
 * It runs on the HTML BEFORE sanitising (renderBlogBody). Both sanitizers then
 * prefix the same stored id; adding ids after sanitising would diverge on a
 * client re-sanitise (a second prefix pass, `scopeReferences` on the in-body
 * `#x` refs).
 *
 * Slug: the heading's plain text (entities decoded), accents folded, lower-case,
 * runs of anything outside [a-z0-9] become one hyphen, capped at 80, `section`
 * when nothing is left. A slug never starts with BLOG_ID_PREFIX.
 *
 * Reservation: a safe id stored on any element (with or without the prefix) is
 * reserved, and a stored safe id on an H2 is kept as written when still free.
 * An unsafe stored id on an H2 is replaced. Duplicates get `-2`, `-3`, …
 *
 * The id is located with parse5 source offsets and spliced into the original
 * string; every other byte is unchanged. The HTML is never rewritten with a
 * regex (repo rule, see the table-scroll gotcha). Walks are iterative.
 */
export function addHeadingIds(html: string): string {
  const fragment = parseFragment(html, { sourceCodeLocationInfo: true, scriptingEnabled: false })
  const elements: Element[] = []
  const stack: Node[] = [...fragment.childNodes].reverse()
  while (stack.length > 0) {
    const node = stack.pop() as Node
    if (!isElement(node)) continue
    elements.push(node)
    if (node.tagName === 'template') continue
    const kids = childrenOf(node)
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i] as Node)
  }

  const reserved = new Set<string>()
  const headings: Element[] = []
  for (const el of elements) {
    if (el.tagName === 'h2') {
      headings.push(el)
      continue
    }
    const stored = normalizedStoredId(el)
    if (stored) reserved.add(stored)
  }
  if (headings.length === 0) return html

  const edits: Edit[] = []
  // Last `-n` suffix handed out per base slug: every lower suffix is already reserved
  // (reservations only grow), so the search resumes there and stays linear overall.
  const lastSuffix = new Map<string, number>()
  for (const h of headings) {
    const stored = normalizedStoredId(h)
    if (stored && !reserved.has(stored)) {
      reserved.add(stored)
      continue
    }
    const base = slugOf(textContent(h))
    let slug = base
    if (reserved.has(base)) {
      let n = (lastSuffix.get(base) ?? 1) + 1
      while (reserved.has(`${base}-${n}`)) n++
      lastSuffix.set(base, n)
      slug = `${base}-${n}`
    }
    reserved.add(slug)

    const loc = h.sourceCodeLocation
    if (!loc?.startTag) continue
    const idLoc = loc.attrs?.id
    if (h.attrs.some((a) => a.name === 'id') && idLoc) {
      edits.push({ start: idLoc.startOffset, end: idLoc.endOffset, text: `id="${slug}"` })
    } else {
      const at = loc.startTag.startOffset + 3
      if (html.slice(at - 3, at).toLowerCase() !== '<h2') continue
      edits.push({ start: at, end: at, text: ` id="${slug}"` })
    }
  }
  if (edits.length === 0) return html

  const pieces: string[] = []
  let cursor = 0
  for (const e of edits.sort((a, b) => a.start - b.start)) {
    pieces.push(html.slice(cursor, e.start), e.text)
    cursor = e.end
  }
  pieces.push(html.slice(cursor))
  return pieces.join('')
}
