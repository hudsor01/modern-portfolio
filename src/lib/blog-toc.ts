import 'server-only'
import { type DefaultTreeAdapterTypes, parse } from 'parse5'
import type { BlogBodyPart } from './blog-body'
import { BLOG_ID_PREFIX } from './blog-sanitize-policy'
import { createContextLogger } from './logger'

const logger = createContextLogger('BlogToc')

type Node = DefaultTreeAdapterTypes.Node
type Element = DefaultTreeAdapterTypes.Element

/** One table-of-contents row: the served heading id and its plain text. */
export interface TocEntry {
  id: string
  text: string
}

/** Fewer H2 headings than this and a post shows no table of contents (D-06). */
const TOC_MIN_HEADINGS = 4

function isElement(node: Node): node is Element {
  return 'tagName' in node
}

function bodyOf(html: string): Element | null {
  const document = parse(`<body>${html}`, { scriptingEnabled: false })
  const root = document.childNodes.find(isElement)
  return root?.childNodes.find((n): n is Element => isElement(n) && n.tagName === 'body') ?? null
}

/** Concatenated descendant text, iterative (hostile bodies nest deeply). */
function textOf(root: Element): string {
  let text = ''
  const stack: Node[] = [...root.childNodes].reverse()
  while (stack.length > 0) {
    const node = stack.pop() as Node
    if (node.nodeName === '#text') {
      text += (node as DefaultTreeAdapterTypes.TextNode).value
    } else if (isElement(node)) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i] as Node)
    }
  }
  return text.replace(/\s+/g, ' ').trim()
}

function collect(html: string, into: TocEntry[]): void {
  const body = bodyOf(html)
  if (!body) return
  const stack: Node[] = [...body.childNodes].reverse()
  while (stack.length > 0) {
    const node = stack.pop() as Node
    if (!isElement(node)) continue
    if (node.tagName === 'h2') {
      const id = node.attrs.find((a) => a.name === 'id')?.value
      if (id?.startsWith(BLOG_ID_PREFIX)) {
        const text = textOf(node)
        if (text) into.push({ id, text })
      }
      continue
    }
    for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i] as Node)
  }
}

/**
 * The table of contents of a post: its H2 headings (D-01), read from the
 * already-sanitised parts so every target exists as served and the text is what
 * the reader sees. Empty below the threshold. Fails closed: on any error no
 * table of contents is shown and the error is reported.
 */
export function postToc(parts: readonly BlogBodyPart[]): TocEntry[] {
  try {
    const entries: TocEntry[] = []
    for (const part of parts) {
      if (part.kind === 'html') collect(part.html, entries)
    }
    return entries.length >= TOC_MIN_HEADINGS ? entries : []
  } catch (error) {
    logger.error(
      'Blog table of contents could not be built; none shown',
      error instanceof Error ? error : new Error(String(error))
    )
    return []
  }
}
