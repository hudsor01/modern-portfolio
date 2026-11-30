import 'server-only'
import { type DefaultTreeAdapterTypes, parse, serialize } from 'parse5'
import sanitizeHtml from 'sanitize-html'
import {
  ALLOWED_URL_SCHEMES,
  BLOG_ID_PREFIX,
  BLOG_POLICY,
  type BlogSanitizeMode,
  ELEMENT_MARKUP_PROBE,
  FORBID_CONTENTS,
  hardenedRel,
  isDataUrlAttribute,
  isForceKeptScrollAttribute,
  isSafeBlogId,
  isTableScrollWrapperShape,
  isUnsafeAttributeValue,
  isValidBlogAttribute,
  restrictClassValue,
  type ScopableElement,
  scopeReferences,
} from './blog-sanitize-policy'

/**
 * The server blog-body sanitizer: the policy of ./blog-sanitize-policy.ts, which
 * the browser applies with DOMPurify (./blog-sanitize.ts), applied without a DOM,
 * so a hard load serves sanitized HTML. Same input, same output string as the
 * browser (src/lib/__tests__/blog-sanitize-parity.test.ts, and the cross-engine
 * e2e/blog-sanitize-parity.spec.ts).
 *
 * Three steps:
 * 1. Normalise with parse5 (the HTML standard's tree builder, as DOMPurify's
 *    DOMParser): the body of a quirks-mode document with scripting disabled, so
 *    misnesting, foster parenting and head-only elements resolve as a browser
 *    resolves them. DOMPurify's structural removals apply to that tree:
 *    comments, FORBID_CONTENTS elements with everything in them, an element
 *    whose text hides markup next to a comment (DOMPurify's mXSS probe), and a
 *    kept element with an `is` attribute (DOMPurify removes it whole). Facts
 *    step 3 needs about DOMPurify's tree (a div's direct TABLE child) are
 *    recorded here, as an internal attribute step 3 reads and removes.
 * 2. sanitize-html over the normalised HTML enforces the allow-lists: elements
 *    not on the list are unwrapped, attribute names not on the list and URLs with
 *    a scheme not on the list are removed. Its parser (htmlparser2) does not
 *    build the standard's tree: it closes an open <p> at <table> even in quirks
 *    mode, so step 3 can see a misnested <p> split where DOMPurify keeps it
 *    whole. That only moves allowed elements (the parity test's `sameDom` and
 *    `structural` cases), and every decision that depends on the tree's shape
 *    is taken from step 1's tree.
 * 3. Re-parse that with parse5 and run DOMPurify's attribute pass with the
 *    blog rules (the client's hooks): trimmed values, the URL check on every
 *    non-URI-safe value, no `data:` URLs, slug ids served as `user-content-<id>`,
 *    class tokens, the table-scroll/pre keeps, rel on target links, then
 *    in-body id references. Serialized by parse5 as `innerHTML` is.
 *
 * Why the output is safe whatever the parsers disagree on: it is parse5's
 * serialization of a tree in which every element is on the allow-list (step 3
 * removes any other, defence in depth) and every attribute passed the policy;
 * text and attribute values are escaped and no allowed element is raw text, so
 * re-parsing it can only rearrange allowed elements.
 *
 * jsdom is never used here: it cannot load in Vercel's function runtime (#272;
 * src/lib/__tests__/no-server-jsdom.test.ts). sanitize-html, htmlparser2 and
 * parse5 are ESM in places and must stay bundled into the server chunks, never
 * external (src/lib/__tests__/server-bundle-externals.test.ts).
 */

type Element = DefaultTreeAdapterTypes.Element
type ParentNode = DefaultTreeAdapterTypes.ParentNode
type ChildNode = DefaultTreeAdapterTypes.ChildNode

const HTML_NS = 'http://www.w3.org/1999/xhtml'
// DOMPurify parses with DOMParser, whose documents have scripting disabled
// (<noscript> content is markup).
const PARSE5_OPTIONS = { scriptingEnabled: false } as const
// DOMPurify keeps leading whitespace the body parse drops.
const LEADING_WHITESPACE = /^[\r\n\t ]+/
/**
 * Set in step 1 on a div whose direct children include a TABLE in DOMPurify's
 * tree; read and removed in step 3. Any stored attribute of this name is removed
 * first, so content cannot fake it.
 */
const TABLE_CHILD_MARK = 'data-blog-sanitize-table-child'

const isElement = (node: ChildNode | ParentNode): node is Element => 'tagName' in node

/** The parsed document's body, or null when it has none (a leading <frameset>). */
function bodyOf(html: string): Element | null {
  const document = parse(html, PARSE5_OPTIONS)
  return bodyElement(document)
}

/**
 * Step 3's parse: the same document parse, but starting in the body, so leading
 * whitespace that step 2 left (text DOMPurify keeps) is not dropped as text
 * before the body. Step 2's output holds no element that belongs in the head.
 */
function bodyOfSanitized(html: string): Element | null {
  return bodyElement(parse(`<body>${html}`, PARSE5_OPTIONS))
}

function bodyElement(document: DefaultTreeAdapterTypes.Document): Element | null {
  const root = document.childNodes.find(isElement)
  return (
    root?.childNodes.find((node): node is Element => isElement(node) && node.tagName === 'body') ??
    null
  )
}

function textContent(node: ParentNode): string {
  let text = ''
  for (const child of node.childNodes) {
    if (child.nodeName === '#text') text += (child as DefaultTreeAdapterTypes.TextNode).value
    else if (isElement(child)) text += textContent(child)
  }
  return text
}

function removeChild(parent: ParentNode, index: number): void {
  const [child] = parent.childNodes.splice(index, 1)
  if (child) child.parentNode = null
}

/** Moves an element's children into its parent in its place (unwrap). */
function unwrap(parent: ParentNode, index: number, element: Element): void {
  const children = element.childNodes
  for (const child of children) child.parentNode = parent
  parent.childNodes.splice(index, 1, ...children)
  element.childNodes = []
  element.parentNode = null
}

// ----- step 1: normalise -----

const hasAttribute = (element: Element, name: string) =>
  element.attrs.some((a) => a.name === name && !a.namespace)

/** DOMPurify's structural removals, before any allow-list, and the table-child mark. */
function removeStructurally(parent: ParentNode, kept: ReadonlySet<string>): void {
  for (let i = 0; i < parent.childNodes.length; ) {
    const child = parent.childNodes[i] as ChildNode
    if (child.nodeName === '#comment') {
      removeChild(parent, i)
      continue
    }
    if (!isElement(child)) {
      i += 1
      continue
    }
    const tag = child.tagName.toLowerCase()
    // An element with no element child whose text spells markup while a comment
    // (or raw text) makes its serialization start a tag: removed whole.
    const probed =
      child.childNodes.length > 0 &&
      !child.childNodes.some(isElement) &&
      ELEMENT_MARKUP_PROBE.test(textContent(child)) &&
      ELEMENT_MARKUP_PROBE.test(serialize(child, PARSE5_OPTIONS))
    const isKept = kept.has(tag) && child.namespaceURI === HTML_NS
    // A kept element loses every attribute off the allow-list; when that is an
    // `is`, DOMPurify (RETURN_DOM) removes the element itself, content included.
    if (probed || (!isKept && FORBID_CONTENTS.has(tag)) || (isKept && hasAttribute(child, 'is'))) {
      removeChild(parent, i)
      continue
    }
    child.attrs = child.attrs.filter((a) => a.name !== TABLE_CHILD_MARK)
    if (
      isKept &&
      tag === 'div' &&
      child.childNodes.some(
        (c) => isElement(c) && c.tagName === 'table' && c.namespaceURI === HTML_NS
      )
    ) {
      child.attrs.push({ name: TABLE_CHILD_MARK, value: '' })
    }
    removeStructurally(child, kept)
    i += 1
  }
}

// ----- step 2: allow-lists (sanitize-html) -----

function sanitizeHtmlOptions(mode: BlogSanitizeMode): sanitizeHtml.IOptions {
  const policy = BLOG_POLICY[mode]
  return {
    allowedTags: [...policy.tags],
    allowedAttributes: {
      '*': [...policy.attrs, 'aria-*'],
      // Kept only where step 3's scroll rule says so.
      pre: ['tabindex'],
      div: ['tabindex', 'role', TABLE_CHILD_MARK],
    },
    // Class tokens are decided by step 3 (restrictClassValue), as on the client.
    allowedClasses: undefined,
    allowedSchemes: [...ALLOWED_URL_SCHEMES],
    allowedSchemesByTag: {},
    allowedSchemesAppliedToAttributes: ['href', 'src'],
    allowProtocolRelative: true,
    // DOMPurify keeps an empty value (`href=""`); step 3 checks it.
    nonBooleanAttributes: [],
    disallowedTagsMode: 'discard',
    // Already removed by step 1; kept here so this step alone never emits them.
    nonTextTags: [...FORBID_CONTENTS],
    enforceHtmlBoundary: false,
  }
}

const OPTIONS: Readonly<Record<BlogSanitizeMode, sanitizeHtml.IOptions>> = {
  full: sanitizeHtmlOptions('full'),
  inline: sanitizeHtmlOptions('inline'),
}

// ----- step 3: DOMPurify's attribute pass with the blog rules -----

/** A parse5 element as the policy's ScopableElement (attribute order kept). */
function scopable(element: Element): ScopableElement {
  return {
    nodeName: element.tagName.toUpperCase(),
    getAttribute: (name) => element.attrs.find((a) => a.name === name)?.value ?? null,
    setAttribute: (name, value) => setAttribute(element, name, value),
    removeAttribute: (name) => removeAttribute(element, name),
  }
}

function setAttribute(element: Element, name: string, value: string): void {
  const attr = element.attrs.find((a) => a.name === name && !a.namespace)
  if (attr) attr.value = value
  else element.attrs.push({ name, value })
}

function removeAttribute(element: Element, name: string): void {
  element.attrs = element.attrs.filter((a) => a.name !== name || a.namespace)
}

/**
 * DOMPurify's _sanitizeAttributes for one element: attributes visited last to
 * first; a changed value is written in place, except a prefixed id, which is
 * removed and re-added (so it moves to the end); then rel on target links.
 */
function sanitizeAttributes(element: Element, mode: BlogSanitizeMode): void {
  const tag = element.tagName
  const nodeName = tag.toUpperCase()
  // Whether DOMPurify's tree gave this div a direct TABLE child (step 1), not this
  // re-parsed tree, where htmlparser2 may have moved a table out of a <p>.
  const hadTableChild = hasAttribute(element, TABLE_CHILD_MARK)
  removeAttribute(element, TABLE_CHILD_MARK)
  const isWrapper = () =>
    isTableScrollWrapperShape(
      nodeName,
      scopable(element).getAttribute('class'),
      hadTableChild ? ['TABLE'] : []
    )
  for (let l = element.attrs.length - 1; l >= 0; l -= 1) {
    const attr = element.attrs[l]
    if (!attr) continue
    const name = attr.name
    const initValue = attr.value
    let value = name === 'value' ? initValue : initValue.trim()
    // The client's uponSanitizeAttribute hooks, in registration order.
    const forceKeep = isForceKeptScrollAttribute(nodeName, name, value, isWrapper)
    let keep = true
    if (isDataUrlAttribute(name, value)) keep = false
    if (name === 'id' && !isSafeBlogId(value)) keep = false
    if (name === 'class') {
      const kept = restrictClassValue(nodeName, value)
      if (kept === null) keep = false
      else value = kept
    }
    if ((name === 'id' || name === 'name') && !value.startsWith(BLOG_ID_PREFIX)) {
      removeAttribute(element, name)
      value = BLOG_ID_PREFIX + value
    }
    if (isUnsafeAttributeValue(name, value)) {
      removeAttribute(element, name)
      continue
    }
    if (forceKeep) continue
    if (!keep || !isValidBlogAttribute(tag, name, value, mode)) {
      removeAttribute(element, name)
      continue
    }
    // A recreated id always changed (it gained the prefix): re-added at the end.
    if (value !== initValue) setAttribute(element, name, value)
  }
  if (tag === 'a' && element.attrs.some((a) => a.name === 'target')) {
    const next = hardenedRel(scopable(element).getAttribute('rel'))
    if (next !== null) setAttribute(element, 'rel', next)
  }
}

/**
 * Walks the re-parsed body in tree order: elements off the allow-list (none are
 * expected after step 2) are removed or unwrapped as DOMPurify would, every other
 * element gets the attribute pass. Returns every kept element, in tree order.
 */
function finishTree(parent: ParentNode, mode: BlogSanitizeMode, kept: Element[]): Element[] {
  const policy = BLOG_POLICY[mode]
  for (let i = 0; i < parent.childNodes.length; ) {
    const child = parent.childNodes[i] as ChildNode
    if (!isElement(child)) {
      if (child.nodeName === '#comment') removeChild(parent, i)
      else i += 1
      continue
    }
    const tag = child.tagName
    if (
      child.namespaceURI !== HTML_NS ||
      !policy.tags.includes(tag) ||
      policy.forbidTags.includes(tag)
    ) {
      if (FORBID_CONTENTS.has(tag.toLowerCase())) removeChild(parent, i)
      else unwrap(parent, i, child)
      continue
    }
    sanitizeAttributes(child, mode)
    kept.push(child)
    finishTree(child, mode, kept)
    i += 1
  }
  return kept
}

/** Sanitize blog-body HTML with the allow-list for `mode`, on the server. */
export function sanitizeBlogHtmlServer(html: string, mode: BlogSanitizeMode): string {
  const lead = LEADING_WHITESPACE.exec(html)?.[0] ?? ''
  const allowed = new Set(BLOG_POLICY[mode].tags)

  // No body, nothing to keep: DOMPurify returns null there (see sanitizeBlogHtml).
  const normalised = bodyOf(html)
  if (normalised === null) return ''
  removeStructurally(normalised, allowed)
  const filtered = sanitizeHtml(serialize(normalised, PARSE5_OPTIONS), OPTIONS[mode])

  const body = bodyOfSanitized(filtered)
  if (body === null) return ''
  const kept = finishTree(body, mode, [])
  scopeReferences(kept.map(scopable))
  return lead + serialize(body, PARSE5_OPTIONS)
}
