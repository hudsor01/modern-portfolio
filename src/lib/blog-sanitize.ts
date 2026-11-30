import DOMPurify, {
  type DOMPurify as Purifier,
  type UponSanitizeAttributeHook,
  type WindowLike,
} from 'dompurify'
import {
  BLOG_POLICY,
  type BlogSanitizeMode,
  hardenedRel,
  isDataUrlAttribute,
  isForceKeptScrollAttribute,
  isSafeBlogId,
  isTableScrollWrapperShape,
  restrictClassValue,
  scopeReferences,
} from './blog-sanitize-policy'

export { BLOG_ID_PREFIX, type BlogSanitizeMode, isSafeBlogId } from './blog-sanitize-policy'

/**
 * The browser blog-body sanitizer: DOMPurify with the shared policy
 * (./blog-sanitize-policy.ts) as config and hooks, run on client renders of a
 * post body (./blog-sanitize.client.ts, over the browser's `window`;
 * BlogPostArticle). The server render sanitizes the same parts with
 * ./blog-sanitize.server.ts (parse5 + sanitize-html, no DOM, no jsdom), which
 * gives the same string for the same input (blog-sanitize-parity.test.ts,
 * e2e/blog-sanitize-parity.spec.ts).
 *
 * Window-agnostic on purpose: createBlogPurifier takes the window, so tests run
 * it over jsdom. No check depends on the window: DOMPurify's SANITIZE_DOM
 * (`id in document`, whose answer differs between jsdom, Chromium, Firefox and
 * WebKit) is off, and every kept id is namespaced instead (see isSafeBlogId), so
 * every engine gives the same string for the same input.
 *
 * The output is not always a fixed point. When DOMPurify unwraps a forbidden
 * element it keeps its content, which can leave a tree the HTML parser would not
 * build (`<a>1<object><a>2</a></object></a>` becomes `<a>1<a>2</a></a>`), so a
 * second pass over the string can change it. What holds: the output is safe after
 * any number of re-parses.
 *
 * `dompurify` is side-effect-free at module load: the factory only touches a
 * window when it is called.
 */

const DOMPURIFY_BASE = {
  ALLOW_DATA_ATTR: false,
  // Off: it drops an id or name that is a property of the purifier's `document`,
  // so its answer depends on the window (jsdom keeps `id="timeline"`, Chromium
  // drops it). SANITIZE_NAMED_PROPS below makes it unnecessary.
  SANITIZE_DOM: false,
  // Every kept id (and name, though `name` is not allowed) becomes
  // `user-content-<id>`; a value that already has the prefix is left alone, so a
  // second pass changes nothing.
  SANITIZE_NAMED_PROPS: true,
  // sanitizeBlogHtml takes the body element and serializes it itself, after
  // scopeReferences; DOMPurify's own string output is that same `body.innerHTML`.
  RETURN_DOM: true,
  RETURN_DOM_FRAGMENT: false,
} as const

const DOMPURIFY_CONFIG = {
  ...DOMPURIFY_BASE,
  ALLOWED_TAGS: [...BLOG_POLICY.full.tags],
  ALLOWED_ATTR: [...BLOG_POLICY.full.attrs],
  FORBID_TAGS: [...BLOG_POLICY.full.forbidTags],
  FORBID_ATTR: [...BLOG_POLICY.full.forbidAttrs],
}

const DOMPURIFY_INLINE_CONFIG = {
  ...DOMPURIFY_BASE,
  ALLOWED_TAGS: [...BLOG_POLICY.inline.tags],
  ALLOWED_ATTR: [...BLOG_POLICY.inline.attrs],
}

const CONFIGS = { full: DOMPURIFY_CONFIG, inline: DOMPURIFY_INLINE_CONFIG } as const

// DOMPurify parses the whole input before it walks it, so an element's children
// are attached when its attributes are visited.
const keepTableScrollAttrs: UponSanitizeAttributeHook = (node, data) => {
  const isWrapper = () =>
    isTableScrollWrapperShape(
      node.nodeName,
      node.getAttribute('class'),
      Array.from(node.children, (child) => child.nodeName)
    )
  if (isForceKeptScrollAttribute(node.nodeName, data.attrName, data.attrValue, isWrapper)) {
    data.forceKeepAttr = true
  }
}

const dropDataUrls: UponSanitizeAttributeHook = (_node, data) => {
  if (isDataUrlAttribute(data.attrName, data.attrValue)) data.keepAttr = false
}

const restrictIds: UponSanitizeAttributeHook = (_node, data) => {
  if (data.attrName === 'id' && !isSafeBlogId(data.attrValue)) data.keepAttr = false
}

const restrictClasses: UponSanitizeAttributeHook = (node, data) => {
  if (data.attrName !== 'class') return
  const kept = restrictClassValue(node.nodeName, data.attrValue)
  if (kept === null) data.keepAttr = false
  else data.attrValue = kept
}

function hardenTargetRel(node: Node): void {
  if (node.nodeName !== 'A') return
  const link = node as Element
  if (!link.hasAttribute('target')) return
  const next = hardenedRel(link.getAttribute('rel'))
  if (next !== null) link.setAttribute('rel', next)
}

/** A DOMPurify instance with the blog hooks registered. */
export type BlogPurifier = Purifier

/**
 * A dedicated DOMPurify instance over `window`, with the blog hooks registered, so
 * they never leak onto the shared `dompurify` default instance. Callers keep one
 * per window (see ./blog-sanitize.client.ts); never one per render.
 */
export function createBlogPurifier(window: WindowLike): BlogPurifier {
  const purifier = DOMPurify(window)
  // An unsupported window makes sanitize() return its input unchanged; fail closed.
  if (!purifier.isSupported) throw new Error('DOMPurify is not supported by this window')
  purifier.addHook('uponSanitizeAttribute', keepTableScrollAttrs)
  purifier.addHook('uponSanitizeAttribute', dropDataUrls)
  purifier.addHook('uponSanitizeAttribute', restrictIds)
  purifier.addHook('uponSanitizeAttribute', restrictClasses)
  purifier.addHook('afterSanitizeAttributes', hardenTargetRel)
  return purifier
}

/** Sanitize blog-body HTML with the allow-list for `mode`. */
export function sanitizeBlogHtml(
  purifier: BlogPurifier,
  html: string,
  mode: BlogSanitizeMode
): string {
  // RETURN_DOM: the sanitized <body> of DOMPurify's own document (typed as Node).
  // null when the parsed document has no body (a leading <frameset>): nothing to keep.
  const node = purifier.sanitize(html, CONFIGS[mode]) as Node | null
  if (node === null) return ''
  if (node.nodeType !== 1) throw new Error('DOMPurify did not return an element')
  const body = node as Element
  scopeReferences(Array.from(body.querySelectorAll('*')))
  return body.innerHTML
}
