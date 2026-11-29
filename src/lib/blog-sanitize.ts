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
 * they run the same DOMPurify version, the same configs and the same hooks, and
 * give the same string for the same input
 * (src/lib/__tests__/blog-sanitize.test.ts runs both on every fixture).
 *
 * Trust model. Stored bodies are admin content written through token-gated
 * endpoints, but the published page no longer relies on that: the server
 * render sanitizes every body before it is served, so a hard load and a soft
 * navigation both show sanitized HTML. The client pass over the server's output
 * is defence in depth with the browser's own parser; DOMPurify's output is a
 * fixed point of these configs, so it changes nothing there.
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
  RETURN_DOM: false,
  RETURN_DOM_FRAGMENT: false,
} as const

// Full config (HTML and RICH_TEXT bodies) with additional tags and attributes
const DOMPURIFY_CONFIG = {
  ...DOMPURIFY_BASE,
  ALLOWED_TAGS: [...BASE_ALLOWED_TAGS, 'small'],
  ALLOWED_ATTR: [...BASE_ALLOWED_ATTR, 'id', 'width', 'height', 'style'],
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
  return purifier
}

/** Sanitize blog-body HTML with the allow-list for `mode`. */
export function sanitizeBlogHtml(
  purifier: BlogPurifier,
  html: string,
  mode: BlogSanitizeMode
): string {
  return purifier.sanitize(html, CONFIGS[mode])
}
