import { TABLE_SCROLL_CLASS } from './table-scroll'

/**
 * The blog-body sanitizer policy, shared by both sanitizers:
 * - the browser one (./blog-sanitize.ts, DOMPurify over the page's window), and
 * - the server one (./blog-sanitize.server.ts, parse5 + sanitize-html), which
 *   reproduces what DOMPurify does with this policy, so a hard load and a client
 *   render serve the same HTML (src/lib/__tests__/blog-sanitize-parity.test.ts).
 *
 * Pure data and string rules: no DOM, no package imports, safe for both bundles.
 */

/** Which allow-list a body part is sanitized with. */
export type BlogSanitizeMode = 'full' | 'inline'

const BASE_ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'em',
  'strong',
  'a',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'img',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'div',
  'span',
] as const

const BASE_ALLOWED_ATTR = [
  'href',
  'src',
  'alt',
  'class',
  'data-language',
  'target',
  'rel',
  'loading',
] as const

interface ModePolicy {
  /** Elements kept (lower-case names). */
  readonly tags: readonly string[]
  /** Attributes kept on any kept element (besides aria-* and the scroll-box keeps). */
  readonly attrs: readonly string[]
  /** Elements DOMPurify's FORBID_TAGS names (all outside `tags` too). */
  readonly forbidTags: readonly string[]
  /** Attribute names DOMPurify's FORBID_ATTR names, matched literally (`on*` is not a pattern). */
  readonly forbidAttrs: readonly string[]
}

/**
 * Full (HTML and RICH_TEXT bodies) and inline (the non-fence parts of a
 * MARKDOWN body; both keep `id`, served with BLOG_ID_PREFIX, so generated
 * heading ids survive in either). No `style`: no stored post uses it, and neither sanitizer
 * sanitizes CSS (`position: fixed` overlays, `url(data:…)` backgrounds).
 */
export const BLOG_POLICY: Readonly<Record<BlogSanitizeMode, ModePolicy>> = {
  full: {
    tags: [...BASE_ALLOWED_TAGS, 'small'],
    attrs: [...BASE_ALLOWED_ATTR, 'id', 'width', 'height'],
    forbidTags: ['script', 'object', 'embed', 'form', 'input', 'button'],
    forbidAttrs: ['on*', 'srcdoc', 'lowsrc', 'dynsrc'],
  },
  inline: {
    tags: [...BASE_ALLOWED_TAGS],
    attrs: [...BASE_ALLOWED_ATTR, 'id'],
    forbidTags: [],
    forbidAttrs: [],
  },
}

/**
 * Elements removed together with everything inside them; any other removed
 * element is unwrapped (its content kept). DOMPurify's default FORBID_CONTENTS,
 * which this policy does not change.
 */
export const FORBID_CONTENTS: ReadonlySet<string> = new Set([
  'annotation-xml',
  'audio',
  'colgroup',
  'desc',
  'foreignobject',
  'head',
  'iframe',
  'math',
  'mi',
  'mn',
  'mo',
  'ms',
  'mtext',
  'noembed',
  'noframes',
  'noscript',
  'plaintext',
  'script',
  'selectedcontent',
  'style',
  'svg',
  'template',
  'thead',
  'title',
  'video',
  'xmp',
])

// ----- attribute values (DOMPurify's _isValidAttribute, with this policy) -----

/** Attribute values that are not URLs: kept without the URL check. */
const URI_SAFE_ATTRIBUTES: ReadonlySet<string> = new Set([
  'alt',
  'class',
  'for',
  'id',
  'label',
  'name',
  'pattern',
  'placeholder',
  'role',
  'summary',
  'title',
  'value',
  'style',
  'xmlns',
])
/** Elements DOMPurify lets carry a `data:` src/href (the dropDataUrls rule then removes it). */
const DATA_URI_TAGS: ReadonlySet<string> = new Set([
  'audio',
  'video',
  'img',
  'source',
  'image',
  'track',
])
// biome-ignore lint/complexity/noUselessEscapeInRegex: DOMPurify's source verbatim (see DOMPURIFY_MIRROR)
const ARIA_ATTR = /^aria-[\-\w]+$/
/** Every non-URI-safe attribute value must look like this once whitespace is removed. */
const IS_ALLOWED_URI =
  // biome-ignore lint/complexity/noUselessEscapeInRegex: DOMPurify's source verbatim (see DOMPURIFY_MIRROR)
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
/** DOMPurify's ATTR_WHITESPACE class, C0 controls included. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: DOMPurify's own ATTR_WHITESPACE class
const ATTR_WHITESPACE = /[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/g
/** URL schemes a link or image may use (relative URLs have none). */
export const ALLOWED_URL_SCHEMES = [
  'http',
  'https',
  'ftp',
  'ftps',
  'mailto',
  'tel',
  'callto',
  'sms',
  'cid',
  'xmpp',
  'matrix',
] as const

/** A value that could close a comment or raw-text element when re-parsed: always removed. */
const UNSAFE_ATTR_VALUE =
  /((--!?|])>)|<\/(style|script|title|xmp|textarea|noscript|iframe|noembed|noframes)/i

/**
 * DOMPurify's ELEMENT_MARKUP_PROBE: an element with no element child whose text
 * and whose serialized content both match it is removed whole (mXSS defence).
 */
export const ELEMENT_MARKUP_PROBE = /<[/\w!]/

/**
 * The DOMPurify internals this policy copies, written as DOMPurify writes them.
 * src/lib/__tests__/blog-sanitize-dompurify-mirror.test.ts compares each with
 * the installed dompurify, so an upgrade that changes one fails CI instead of
 * splitting the server sanitizer from the browser one.
 */
export const DOMPURIFY_MIRROR = {
  FORBID_CONTENTS,
  URI_SAFE_ATTRIBUTES,
  DATA_URI_TAGS,
  ARIA_ATTR,
  IS_ALLOWED_URI,
  ATTR_WHITESPACE,
  UNSAFE_ATTR_VALUE,
  ELEMENT_MARKUP_PROBE,
} as const

/** Whether DOMPurify removes this attribute value outright, even one a rule force-keeps. */
export function isUnsafeAttributeValue(name: string, value: string): boolean {
  if (UNSAFE_ATTR_VALUE.test(value)) return true
  return name.toLowerCase() === 'attributename' && value.includes('href')
}

/**
 * Whether an attribute may stay on a kept element: forbidden names go, aria-*
 * stays, other names must be in the mode's allow-list, and every value that is
 * not URI-safe must pass the URL check (a relative URL or an allowed scheme).
 */
export function isValidBlogAttribute(
  tag: string,
  name: string,
  value: string,
  mode: BlogSanitizeMode
): boolean {
  const policy = BLOG_POLICY[mode]
  if (policy.forbidAttrs.includes(name)) return false
  if (name === 'patchsrc' || (name === 'for' && tag !== 'label' && tag !== 'output')) return false
  if (ARIA_ATTR.test(name)) return true
  if (!policy.attrs.includes(name)) return false
  if (URI_SAFE_ATTRIBUTES.has(name)) return true
  if (IS_ALLOWED_URI.test(value.replace(ATTR_WHITESPACE, ''))) return true
  if ((name === 'src' || name === 'href') && value.startsWith('data:') && DATA_URI_TAGS.has(tag)) {
    return true
  }
  return !value
}

// ----- the blog rules (DOMPurify hooks on the client) -----

/**
 * `data:` URLs are never kept in `href` or `src`: blog bodies have no use for
 * inline data, and DOMPurify allows them in img `src` whatever its URL check
 * says. The characters DOMPurify treats as attribute whitespace are removed
 * first, as a browser's URL parser ignores tabs and newlines inside a scheme.
 */
export function isDataUrlAttribute(name: string, value: string): boolean {
  if (name !== 'href' && name !== 'src') return false
  return /^data:/i.test(value.replace(ATTR_WHITESPACE, ''))
}

/**
 * Ids (both modes): the stored id must be slug-shaped (lower-case letters and digits, joined
 * by single hyphens), and it is then served as `user-content-<id>`, so
 * `<h2 id="pricing">` becomes `<h2 id="user-content-pricing">`.
 *
 * Why the prefix. An element id is also a global (`window[id]`) wherever no real
 * global of that name exists, and the first element in tree order wins every id
 * lookup. A stored `id="__next_f"` made `self.__next_f` the element and stopped
 * the page hydrating; a stored `id="related-posts-heading"` would take over the
 * "Related reading" landmark's name. Every kept id now starts with
 * `user-content-`, which has hyphens and so is no JavaScript identifier (no bare
 * or dotted global read can reach it), and no id outside the article uses the
 * prefix (e2e/blog-id-namespace.spec.ts checks the page shell). No deny-list of
 * page or runtime names is needed.
 *
 * The slug check runs on the stored value, before the prefix is added. A value
 * that already carries the prefix is kept as written, so a second pass does not
 * prefix twice.
 */
const SAFE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const BLOG_ID_PREFIX = 'user-content-'

/** Whether a stored `id` may be kept (it is then served with BLOG_ID_PREFIX). */
export function isSafeBlogId(id: string): boolean {
  return SAFE_ID.test(id)
}

/**
 * Class tokens are kept only where this site's own markup puts them: the
 * generated `table-scroll` wrapper (a DIV, see ./table-scroll) and marked's
 * `language-*` on code (CODE or PRE). Every other token goes, so stored content
 * cannot pull in the site's utilities (`fixed inset-0 z-50`, `sr-only`) to cover
 * or hide parts of the page. No stored post carries a class of its own.
 */
const LANGUAGE_CLASS = /^language-\S+$/
const HTML_WHITESPACE = /[\t\n\f\r ]+/

function isAllowedClass(nodeName: string, token: string): boolean {
  if (token === TABLE_SCROLL_CLASS) return nodeName === 'DIV'
  return LANGUAGE_CLASS.test(token) && (nodeName === 'CODE' || nodeName === 'PRE')
}

/**
 * The class value kept on an element (upper-case `nodeName`): the same string
 * when every token is allowed, the allowed tokens joined by one space when some
 * are not, or null (remove the attribute) when none is.
 */
export function restrictClassValue(nodeName: string, value: string): string | null {
  const tokens = value.split(HTML_WHITESPACE).filter(Boolean)
  const kept = tokens.filter((token) => isAllowedClass(nodeName, token))
  if (kept.length === 0) return null
  return kept.length === tokens.length ? value : kept.join(' ')
}

/**
 * Scrollers must stay keyboard-scrollable, but no other element may gain a tab
 * stop or landmark from stored content. tabindex/role are therefore NOT in the
 * allow-lists; this rule force-keeps exactly: tabindex="0" on PRE and on a
 * table-scroll wrapper, and role="region" on that wrapper. A wrapper is a DIV
 * whose class is exactly `table-scroll` with a direct TABLE child ("a direct
 * TABLE child", not "exactly one child": the parser foster-parents stray table
 * content into the wrapper before the table). wrapTables strips stored
 * table-scroll classes, and the TABLE-child check keeps a stored div that slips
 * through from becoming a region around anything but a table. aria-label passes
 * as any aria-* attribute does.
 */
export function isForceKeptScrollAttribute(
  nodeName: string,
  name: string,
  value: string,
  isTableScrollWrapper: () => boolean
): boolean {
  if (name === 'tabindex' && value === '0') {
    return nodeName === 'PRE' || (nodeName === 'DIV' && isTableScrollWrapper())
  }
  return name === 'role' && value === 'region' && nodeName === 'DIV' && isTableScrollWrapper()
}

/** The table-scroll wrapper test, over an element's class and its children's names. */
export function isTableScrollWrapperShape(
  nodeName: string,
  classValue: string | null,
  childNames: Iterable<string>
): boolean {
  if (nodeName !== 'DIV' || classValue !== TABLE_SCROLL_CLASS) return false
  for (const child of childNames) if (child === 'TABLE') return true
  return false
}

/**
 * Every link with a `target` gets `rel` tokens `noopener` and `noreferrer`, and
 * never `opener`: without them the opened page gets `window.opener` and can
 * navigate this tab (a named target does not imply noopener, and `rel="opener"`
 * turns the `_blank` default off). Other rel tokens are kept, and a rel that
 * already has both and no opener is left byte-identical (marked's external
 * links). Returns the rel to set, or null when it stays as it is.
 */
const REQUIRED_REL = ['noopener', 'noreferrer'] as const
export function hardenedRel(current: string | null): string | null {
  const tokens = (current ?? '')
    .split(HTML_WHITESPACE)
    .filter((t) => t && t.toLowerCase() !== 'opener')
  for (const required of REQUIRED_REL) {
    if (!tokens.some((t) => t.toLowerCase() === required)) tokens.push(required)
  }
  const next = tokens.join(' ')
  return next === current ? null : next
}

/** ARIA attributes whose value is a list of id references (IDREFS). */
const IDREF_ARIA_ATTRS = [
  'aria-actions',
  'aria-activedescendant',
  'aria-controls',
  'aria-describedby',
  'aria-details',
  'aria-errormessage',
  'aria-flowto',
  'aria-labelledby',
  'aria-owns',
] as const

/** The element operations scopeReferences needs (a DOM Element satisfies it). */
export interface ScopableElement {
  readonly nodeName: string
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

/**
 * After the walk, references inside the body are scoped to the body, since every
 * id it keeps was renamed. `elements` is every element of the body, in tree order.
 * - A fragment link `href="#x"` becomes `href="#user-content-x"` when the body
 *   keeps an element with that id. Any other fragment (one already prefixed, one
 *   naming a page id such as `#main-content`, or one matching nothing) is left as
 *   written: following it only scrolls, as before.
 * - An ARIA id reference (IDREF_ARIA_ATTRS) keeps only the tokens that name an
 *   element the body keeps, prefixed the same way; if none is left the attribute
 *   is removed. So stored content can neither relabel nor re-parent (aria-owns)
 *   anything outside the article. No stored post carries one.
 * Running it on its own output changes nothing.
 */
export function scopeReferences(elements: readonly ScopableElement[]): void {
  const ids = new Set<string>()
  for (const el of elements) {
    const id = el.getAttribute('id')
    if (id !== null) ids.add(id)
  }
  const inBody = (token: string): string | null => {
    if (token.startsWith(BLOG_ID_PREFIX) && ids.has(token)) return token
    const prefixed = BLOG_ID_PREFIX + token
    return ids.has(prefixed) ? prefixed : null
  }
  for (const link of elements) {
    if (link.nodeName !== 'A') continue
    const href = link.getAttribute('href')
    if (href === null || !href.startsWith('#')) continue
    const target = href.slice(1)
    if (target === '' || target.startsWith(BLOG_ID_PREFIX)) continue
    if (ids.has(BLOG_ID_PREFIX + target)) link.setAttribute('href', `#${BLOG_ID_PREFIX}${target}`)
  }
  for (const name of IDREF_ARIA_ATTRS) {
    for (const el of elements) {
      const value = el.getAttribute(name)
      if (value === null) continue
      const kept = value
        .split(HTML_WHITESPACE)
        .filter(Boolean)
        .map(inBody)
        .filter((token): token is string => token !== null)
      if (kept.length === 0) el.removeAttribute(name)
      else if (kept.join(' ') !== value) el.setAttribute(name, kept.join(' '))
    }
  }
}
