import DOMPurify, {
  type DOMPurify as Purifier,
  type UponSanitizeAttributeHook,
  type WindowLike,
} from 'dompurify'
import { TABLE_SCROLL_CLASS } from './table-scroll'

/**
 * The one blog-body sanitizer: allow-lists, hooks and sanitize core shared by the
 * server render and the client.
 *
 * Window-agnostic on purpose. The server builds its purifier over a jsdom window
 * (./blog-sanitize.server.ts, `server-only`); the browser builds one over its own
 * `window` (./blog-sanitize.client.ts). Both go through createBlogPurifier, so
 * they run the same DOMPurify version, the same configs and the same hooks. No
 * check depends on the window: DOMPurify's SANITIZE_DOM (`id in document`, whose
 * answer differs between jsdom, Chromium, Firefox and WebKit) is off, and every
 * kept id is namespaced instead (see restrictIds). So the server and a browser
 * give the same string for the same input (e2e/blog-sanitize-parity.spec.ts
 * checks jsdom against Chromium, Firefox and WebKit on every fixture).
 *
 * The output is not always a fixed point. When DOMPurify unwraps a forbidden
 * element it keeps its content, which can leave a tree the HTML parser would not
 * build (`<a>1<object><a>2</a></object></a>` becomes `<a>1<a>2</a></a>`), so a
 * second pass over the string can change it. What holds: the output is safe after
 * any number of re-parses, and a browser builds the same DOM from the server string
 * (a hard load) as from the client pass over it (a soft navigation); the parity
 * spec checks both.
 *
 * Trust model. Stored bodies are admin content written through token-gated
 * endpoints, but the published page does not rely on that: the server render
 * sanitizes every body before it is served, so a hard load and a soft navigation
 * both show sanitized HTML.
 *
 * `dompurify` is side-effect-free at module load: the factory only touches a
 * window when it is called.
 */

/** Which allow-list a body part is sanitized with. */
export type BlogSanitizeMode = 'full' | 'inline'

// Base allowed tags for sanitization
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

// Base allowed attributes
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

// Shared DOMPurify base configuration
const DOMPURIFY_BASE = {
  ALLOW_DATA_ATTR: false,
  // Off: it drops an id or name that is a property of the purifier's `document`,
  // so its answer depends on the window (jsdom keeps `id="timeline"`, Chromium
  // drops it). SANITIZE_NAMED_PROPS below makes it unnecessary.
  SANITIZE_DOM: false,
  // Every kept id (and name, though `name` is not allowed) becomes
  // `user-content-<id>`; a value that already has the prefix is left alone, so a
  // second pass changes nothing. See restrictIds.
  SANITIZE_NAMED_PROPS: true,
  // sanitizeBlogHtml takes the body element and serializes it itself, after
  // scopeReferences; DOMPurify's own string output is that same `body.innerHTML`.
  RETURN_DOM: true,
  RETURN_DOM_FRAGMENT: false,
} as const

// Full config (HTML and RICH_TEXT bodies) with additional tags and attributes.
// No `style`: no stored post uses it, and DOMPurify does not sanitize CSS
// (`position: fixed` overlays, `url(data:…)` backgrounds).
const DOMPURIFY_CONFIG = {
  ...DOMPURIFY_BASE,
  ALLOWED_TAGS: [...BASE_ALLOWED_TAGS, 'small'],
  ALLOWED_ATTR: [...BASE_ALLOWED_ATTR, 'id', 'width', 'height'],
  FORBID_TAGS: ['script', 'object', 'embed', 'form', 'input', 'button'],
  FORBID_ATTR: ['on*', 'srcdoc', 'lowsrc', 'dynsrc'],
}

// Simplified config for the non-fence parts of a MARKDOWN body
const DOMPURIFY_INLINE_CONFIG = {
  ...DOMPURIFY_BASE,
  ALLOWED_TAGS: [...BASE_ALLOWED_TAGS],
  ALLOWED_ATTR: [...BASE_ALLOWED_ATTR],
}

const CONFIGS = { full: DOMPURIFY_CONFIG, inline: DOMPURIFY_INLINE_CONFIG } as const

// Scrollers must stay keyboard-scrollable, but no other element may gain a tab
// stop or landmark from stored content. tabindex/role are therefore NOT in the
// allow-lists; this hook force-keeps exactly: tabindex="0" on PRE and on a
// div.table-scroll with a direct TABLE child, and role="region" on that div.
// aria-label passes through DOMPurify's default ARIA allowance. wrapTables strips
// stored table-scroll classes (in every document it rewrites), and the TABLE-child
// check keeps a stored div that slips through from becoming a region around
// anything but a table. "A direct TABLE child", not "exactly one child": the
// parser foster-parents stray table content into the wrapper before the table,
// so the region is kept in that case too. DOMPurify parses the whole input before
// it walks it, so the div's children are attached when its attributes are visited.
function isTableScrollWrapper(node: Element): boolean {
  if (node.nodeName !== 'DIV' || node.getAttribute('class') !== TABLE_SCROLL_CLASS) return false
  for (const child of node.children) if (child.nodeName === 'TABLE') return true
  return false
}

const keepTableScrollAttrs: UponSanitizeAttributeHook = (node, data) => {
  const isTableScroll = isTableScrollWrapper(node)
  if (data.attrName === 'tabindex' && data.attrValue === '0') {
    if (node.nodeName === 'PRE' || isTableScroll) data.forceKeepAttr = true
  } else if (data.attrName === 'role' && data.attrValue === 'region' && isTableScroll) {
    data.forceKeepAttr = true
  }
}

// DOMPurify allows `data:` URLs in `src` on its DATA_URI_TAGS (img among them),
// whatever ALLOWED_URI_REGEXP says, and no config option removes a tag from that
// set. Blog bodies have no use for inline data, so this hook drops every `href` or
// `src` whose value is a `data:` URL. The value is already entity-decoded; the
// characters DOMPurify itself treats as attribute whitespace are removed first, as
// a browser's URL parser ignores tabs and newlines inside a scheme (`d&#9;ata:`).
// biome-ignore lint/suspicious/noControlCharactersInRegex: DOMPurify's own ATTR_WHITESPACE class, C0 controls included
const ATTR_WHITESPACE = /[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/g
const dropDataUrls: UponSanitizeAttributeHook = (_node, data) => {
  if (data.attrName !== 'href' && data.attrName !== 'src') return
  if (/^data:/i.test(data.attrValue.replace(ATTR_WHITESPACE, ''))) data.keepAttr = false
}

/**
 * Ids: the stored id must be slug-shaped (lower-case letters and digits, joined
 * by single hyphens), and DOMPurify then prefixes it (SANITIZE_NAMED_PROPS), so
 * `<h2 id="pricing">` is served as `<h2 id="user-content-pricing">`.
 *
 * Why the prefix. An element id is also a global (`window[id]`) wherever no real
 * global of that name exists, and the first element in tree order wins every id
 * lookup. A stored `id="__next_f"` made `self.__next_f` the element and stopped
 * the page hydrating; a stored `id="related-posts-heading"` would take over the
 * "Related reading" landmark's name. Every kept id now starts with
 * `user-content-`, which has hyphens and so is no JavaScript identifier (no bare
 * or dotted global read can reach it), and no id outside the article uses the
 * prefix (blog-sanitized-html.spec.ts checks the served page shell). No
 * deny-list of page or runtime names is needed.
 *
 * The slug check runs on the stored value, before the prefix is added. A value
 * that already carries the prefix is kept as written, which keeps a second pass
 * (the client's) from prefixing twice.
 */
const SAFE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const BLOG_ID_PREFIX = 'user-content-'

/** Whether a stored `id` may be kept (it is then served with BLOG_ID_PREFIX). */
export function isSafeBlogId(id: string): boolean {
  return SAFE_ID.test(id)
}

const restrictIds: UponSanitizeAttributeHook = (_node, data) => {
  if (data.attrName === 'id' && !isSafeBlogId(data.attrValue)) data.keepAttr = false
}

/** ARIA attributes whose value is a list of id references (IDREFS). */
const IDREF_ARIA_ATTRS = [
  'aria-activedescendant',
  'aria-controls',
  'aria-describedby',
  'aria-details',
  'aria-errormessage',
  'aria-flowto',
  'aria-labelledby',
  'aria-owns',
] as const

/**
 * After the walk, references inside the body are scoped to the body, since every
 * id it keeps was renamed:
 * - A fragment link `href="#x"` becomes `href="#user-content-x"` when the body
 *   keeps an element with that id. Any other fragment (one already prefixed, one
 *   naming a page id such as `#main-content`, or one matching nothing) is left as
 *   written: following it only scrolls, as before.
 * - An ARIA id reference (IDREF_ARIA_ATTRS) keeps only the tokens that name an
 *   element the body keeps, prefixed the same way; if none is left the attribute
 *   is removed. So stored content can neither relabel nor re-parent (aria-owns)
 *   anything outside the article. No stored post carries one.
 * Running it on its own output changes nothing, so the client pass agrees.
 */
function scopeReferences(body: Element): void {
  const ids = new Set<string>()
  for (const el of body.querySelectorAll('[id]')) ids.add(el.getAttribute('id') ?? '')
  const inBody = (token: string): string | null => {
    if (token.startsWith(BLOG_ID_PREFIX) && ids.has(token)) return token
    const prefixed = BLOG_ID_PREFIX + token
    return ids.has(prefixed) ? prefixed : null
  }
  for (const link of body.querySelectorAll('a[href^="#"]')) {
    const href = link.getAttribute('href') ?? ''
    const target = href.slice(1)
    if (target === '' || target.startsWith(BLOG_ID_PREFIX)) continue
    if (ids.has(BLOG_ID_PREFIX + target)) link.setAttribute('href', `#${BLOG_ID_PREFIX}${target}`)
  }
  for (const name of IDREF_ARIA_ATTRS) {
    for (const el of body.querySelectorAll(`[${name}]`)) {
      const value = el.getAttribute(name) ?? ''
      const kept = value
        .split(/[\t\n\f\r ]+/)
        .filter(Boolean)
        .map(inBody)
        .filter((token): token is string => token !== null)
      if (kept.length === 0) el.removeAttribute(name)
      else if (kept.join(' ') !== value) el.setAttribute(name, kept.join(' '))
    }
  }
}

/**
 * Class tokens are kept only where this site's own markup puts them: the
 * generated `table-scroll` wrapper (a DIV, see ./table-scroll) and marked's
 * `language-*` on code (CODE or PRE). Every other token goes, so stored content
 * cannot pull in the site's utilities (`fixed inset-0 z-50`, `sr-only`) to cover
 * or hide parts of the page. No stored post carries a class of its own.
 */
const LANGUAGE_CLASS = /^language-\S+$/
function isAllowedClass(nodeName: string, token: string): boolean {
  if (token === TABLE_SCROLL_CLASS) return nodeName === 'DIV'
  return LANGUAGE_CLASS.test(token) && (nodeName === 'CODE' || nodeName === 'PRE')
}

const restrictClasses: UponSanitizeAttributeHook = (node, data) => {
  if (data.attrName !== 'class') return
  const tokens = data.attrValue.split(/[\t\n\f\r ]+/).filter(Boolean)
  const kept = tokens.filter((token) => isAllowedClass(node.nodeName, token))
  if (kept.length === 0) data.keepAttr = false
  else if (kept.length !== tokens.length) data.attrValue = kept.join(' ')
}

/**
 * Every link with a `target` gets `rel` tokens `noopener` and `noreferrer`, and
 * never `opener`: without them the opened page gets `window.opener` and can
 * navigate this tab (a named target does not imply noopener, and `rel="opener"`
 * turns the `_blank` default off). Other rel tokens are kept, and a rel that
 * already has both and no opener is left byte-identical (marked's external links).
 */
const REQUIRED_REL = ['noopener', 'noreferrer'] as const
function hardenTargetRel(node: Node): void {
  if (node.nodeName !== 'A') return
  const link = node as Element
  if (!link.hasAttribute('target')) return
  const current = link.getAttribute('rel') ?? ''
  const tokens = current.split(/[\t\n\f\r ]+/).filter((t) => t && t.toLowerCase() !== 'opener')
  for (const required of REQUIRED_REL) {
    if (!tokens.some((t) => t.toLowerCase() === required)) tokens.push(required)
  }
  const next = tokens.join(' ')
  if (next !== current) link.setAttribute('rel', next)
}

/** A DOMPurify instance with the blog hooks registered. */
export type BlogPurifier = Purifier

/**
 * A dedicated DOMPurify instance over `window`, with the blog hooks registered, so
 * they never leak onto the shared `dompurify` default instance. Callers keep one
 * per runtime (see the server and client entries); never one per render.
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
  const node = purifier.sanitize(html, CONFIGS[mode])
  if (node.nodeType !== 1) throw new Error('DOMPurify did not return an element')
  const body = node as Element
  scopeReferences(body)
  return body.innerHTML
}
