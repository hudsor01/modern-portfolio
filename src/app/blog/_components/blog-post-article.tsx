'use client'

import type React from 'react'
import { useEffect, useRef, useState } from 'react'

import { Copy, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CONTROL_HOVER } from '@/components/ui/control'
import { cn } from '@/lib/utils'
import { TABLE_SCROLL_CLASS, focusablePre, wrapTables } from '@/lib/table-scroll'
import { markdownToHtml, decodeHtmlEntities, stripLeadingTitleHeading } from '@/lib/markdown'
import type { ContentType } from '@/types/blog'
// Plain `dompurify` (browser-only). Module-load is side-effect-free —
// the factory only touches `window` when `.sanitize()` is called. We
// previously used `isomorphic-dompurify`, which pulled `jsdom` into the
// server bundle; under Next.js 16 / Turbopack production runtime, jsdom's
// `data/patch.json` lookup fails ("Cannot find module '../data/patch.json'
// from ''") and 500s every /blog/[slug] render. The `sanitizeHtml` helper
// below gates the sanitize call on `typeof window`, so the server render is
// the unsanitized DB HTML after only wrapTables/focusablePre (acceptable —
// blog content comes from our own token-gated DB, not untrusted user input).
// Hydration does not sanitize it afterwards: React never compares or patches
// dangerouslySetInnerHTML content when it hydrates, so on a hard load the
// served HTML is the DOM the visitor keeps. DOMPurify (with the hook below)
// runs only when this component renders on the client, i.e. after a
// client-side (soft) navigation.
import DOMPurify, { type UponSanitizeAttributeHook } from 'dompurify'
import { createContextLogger } from '@/lib/logger'
import { TIMING_CONSTANTS } from '@/lib/ui-thresholds'

const logger = createContextLogger('BlogContent')

// Scrollers must stay keyboard-scrollable, but no other element may gain a tab
// stop or landmark from stored content. tabindex/role are therefore NOT in the
// allow-lists; this hook force-keeps exactly: tabindex="0" on PRE and on a
// div.table-scroll with a direct TABLE child, and role="region" on that div.
// aria-label passes through DOMPurify's default ARIA allowance. wrapTables strips
// stored table-scroll classes (in every document it rewrites), and the TABLE-child
// check keeps a stored div that slips through from becoming a region around
// anything but a table. "A direct TABLE child", not "exactly one child": the
// parser foster-parents stray table content into the wrapper before the table,
// and the server render keeps the region in that case too, so a hard load and a
// soft navigation agree. DOMPurify parses the whole input before it walks it, so
// the div's children are attached when its attributes are visited.
// This allowance is defence in depth for the client-render (soft navigation)
// path only: a hard load serves the unsanitized server render described above,
// and stored content is trusted admin content.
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

// Dedicated instance so the hook never leaks onto the shared DOMPurify singleton.
let purifier: ReturnType<typeof DOMPurify> | undefined
function getPurifier(): ReturnType<typeof DOMPurify> {
  if (!purifier) {
    purifier = DOMPurify(window)
    purifier.addHook('uponSanitizeAttribute', keepTableScrollAttrs)
  }
  return purifier
}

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

// Full config with additional tags and attributes
const DOMPURIFY_CONFIG = {
  ...DOMPURIFY_BASE,
  ALLOWED_TAGS: [...BASE_ALLOWED_TAGS, 'small'],
  ALLOWED_ATTR: [...BASE_ALLOWED_ATTR, 'id', 'width', 'height', 'style'],
  FORBID_TAGS: ['script', 'object', 'embed', 'form', 'input', 'button'],
  FORBID_ATTR: ['on*', 'srcdoc', 'lowsrc', 'dynsrc'],
}

// Simplified config for inline content
const DOMPURIFY_INLINE_CONFIG = {
  ...DOMPURIFY_BASE,
  ALLOWED_TAGS: [...BASE_ALLOWED_TAGS],
  ALLOWED_ATTR: [...BASE_ALLOWED_ATTR],
}

interface BlogContentProps {
  content: string
  contentType: ContentType
  /** Post title: a body that opens by repeating it has that heading dropped at render. */
  title?: string
  className?: string
  allowCopy?: boolean
}

interface CodeBlockProps {
  children: string
  className?: string
  language?: string
  allowCopy: boolean
}

// Module-level on purpose: declared inside BlogPostArticle, every copy click
// re-rendered the article with a new component type and React remounted every
// block (losing focus on the button). Copied state is per block for the same
// reason — keyed by code string, identical blocks flipped together.
function CodeBlock({ children, className, language = 'text', allowCopy }: CodeBlockProps) {
  const [copied, setCopied] = useState(false)
  const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const codeString = String(children).replace(/\n$/, '')

  useEffect(() => () => clearTimeout(resetTimer.current), [])

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(codeString)
      setCopied(true)
      clearTimeout(resetTimer.current)
      resetTimer.current = setTimeout(
        () => setCopied(false),
        TIMING_CONSTANTS.CLIPBOARD_COPY_DISPLAY
      )
    } catch (err) {
      logger.error('Failed to copy code', err instanceof Error ? err : new Error(String(err)))
    }
  }

  return (
    <div className={cn('relative group my-6', className)}>
      {allowCopy && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={copied ? 'Copied' : 'Copy code'}
          className={cn(
            'absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity z-10 bg-black/50 text-white',
            CONTROL_HOVER.overlay
          )}
          onClick={copyToClipboard}
        >
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        </Button>
      )}
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scroll container must be keyboard-scrollable when a line overflows (WCAG 2.1.1, axe scrollable-region-focusable)
        tabIndex={0}
        className={cn('rounded-lg text-sm p-4 overflow-x-auto', 'bg-muted text-foreground')}
      >
        <code className={`language-${language}`}>{codeString}</code>
      </pre>
    </div>
  )
}

export function BlogPostArticle({
  content,
  contentType = 'MARKDOWN',
  title,
  className,
  allowCopy = true,
}: BlogContentProps) {
  // No-op on the server; sanitizes only client renders (soft navigation). See top of file.
  function sanitizeHtml(
    html: string,
    config: typeof DOMPURIFY_CONFIG | typeof DOMPURIFY_INLINE_CONFIG
  ): string {
    if (typeof window === 'undefined') return html
    return getPurifier().sanitize(html, config)
  }

  // Extract and render code blocks for markdown. `marked` emits
  // `<pre><code class="language-x">…</code></pre>` with the body HTML-escaped;
  // we split those out into the themed <CodeBlock> (copy button) and decode the
  // entities so React renders the original source rather than double-escaping.
  // Known limitation (pre-existing): a fence inside raw-HTML table markup splits the table across part divs.
  function renderMarkdownWithCodeBlocks(html: string): React.ReactNode[] {
    const parts = html.split(/(<pre><code(?: class="language-[\w-]+")?>[\s\S]*?<\/code><\/pre>)/g)

    return parts.map((part, index) => {
      const codeBlockMatch = part.match(
        /^<pre><code(?: class="language-([\w-]+)")?>([\s\S]*?)<\/code><\/pre>$/
      )

      if (codeBlockMatch) {
        const [, language, code] = codeBlockMatch
        return (
          <CodeBlock
            key={index}
            language={language || 'text'}
            className="my-6"
            allowCopy={allowCopy}
          >
            {decodeHtmlEntities(code || '')}
          </CodeBlock>
        )
      }

      return (
        <div
          key={index}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: blog HTML from trusted token-gated DB; DOMPurify runs on client renders only (see top of file)
          dangerouslySetInnerHTML={{
            __html: sanitizeHtml(focusablePre(part), DOMPURIFY_INLINE_CONFIG),
          }}
        />
      )
    })
  }

  // Process content: parse markdown if needed, sanitize for non-markdown content.
  // For HTML/RICH_TEXT content, defensively demote any in-body <h1> to <h2> so
  // we never get a double-h1 alongside the page title in blog-post-layout.tsx.
  // (Markdown content has its headings demoted by markdownToHtml.) Browser audit
  // surfaced this on `/blog/stop-using-generic-scripts...` — the post body
  // shipped with a literal <h1> matching the page title.
  const demoteH1 = (html: string): string =>
    html.replace(/<h1(\s[^>]*)?>/gi, '<h2$1>').replace(/<\/h1>/gi, '</h2>')
  const renderedContent =
    contentType === 'MARKDOWN'
      ? markdownToHtml(content)
      : focusablePre(wrapTables(demoteH1(content)))
  const processedContent = title
    ? stripLeadingTitleHeading(renderedContent, title)
    : renderedContent
  const sanitizedContent = sanitizeHtml(processedContent, DOMPURIFY_CONFIG)

  return (
    <div className={cn('blog-content animate-fade-in-up', className)}>
      {contentType === 'MARKDOWN' ? (
        renderMarkdownWithCodeBlocks(processedContent)
      ) : (
        // biome-ignore lint/security/noDangerouslySetInnerHtml: blog HTML from trusted token-gated DB; DOMPurify runs on client renders only (see top of file)
        <div dangerouslySetInnerHTML={{ __html: sanitizedContent }} />
      )}
    </div>
  )
}
