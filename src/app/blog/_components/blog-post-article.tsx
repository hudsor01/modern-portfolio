'use client'

import { useEffect, useRef, useState } from 'react'

import { Copy, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CONTROL_HOVER } from '@/components/ui/control'
import { cn } from '@/lib/utils'
import type { BlogBodyPart } from '@/lib/blog-body'
import { sanitizeBlogHtml } from '@/lib/blog-sanitize'
import { clientBlogPurifier } from '@/lib/blog-sanitize.client'
import { createContextLogger } from '@/lib/logger'
import { TIMING_CONSTANTS } from '@/lib/ui-thresholds'

const logger = createContextLogger('BlogContent')

/**
 * Draws a post body from the parts BlogPostBody rendered on the server
 * (src/lib/blog-body.ts): the table-scroll wrappers and focusable pre boxes are
 * already in them, so the served HTML has them too.
 *
 * Sanitizing is client-only (src/lib/blog-sanitize.ts over the browser's
 * window). The server render returns each part as stored: blog bodies come from
 * token-gated admin writes, and the server has no DOM to run DOMPurify on (a
 * jsdom window failed to load on Vercel: #272, reverted in #273; the guard
 * src/lib/__tests__/no-server-jsdom.test.ts keeps jsdom out of server code). On a
 * hard load React does not apply dangerouslySetInnerHTML while hydrating, so the
 * served DOM stays as parsed; the client pass protects soft navigations, whose
 * parts arrive in the RSC payload.
 */
interface BlogContentProps {
  parts: readonly BlogBodyPart[]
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

export function BlogPostArticle({ parts, className, allowCopy = true }: BlogContentProps) {
  const onClient = typeof window !== 'undefined'
  return (
    <div className={cn('blog-content animate-fade-in-up', className)}>
      {parts.map((part, index) =>
        part.kind === 'code' ? (
          <CodeBlock key={index} language={part.language} className="my-6" allowCopy={allowCopy}>
            {part.code}
          </CodeBlock>
        ) : (
          <div
            key={index}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: blog HTML from token-gated admin writes, sanitized on client renders via DOMPurify (see top of file)
            dangerouslySetInnerHTML={{
              __html: onClient
                ? sanitizeBlogHtml(clientBlogPurifier(), part.html, part.mode)
                : part.html,
            }}
          />
        )
      )}
    </div>
  )
}
