'use client'

import { useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import type { TocEntry } from '@/lib/blog-toc'
import { TocList } from './toc-list'

/**
 * Where a heading counts as reached: the `.blog-content h2` scroll-margin-top of
 * 5rem (globals.css; pinned by toc-card.test.tsx), which is 70px at the 14px root
 * (the sticky header is 56px). The observer's rootMargin derives from the same value.
 */
const SPY_LINE_REM = 5
const ROOT_FONT_PX = 14
const SPY_LINE_PX = SPY_LINE_REM * ROOT_FONT_PX

/** The card is `hidden lg:block`; Tailwind lg is 64rem (media queries use the 16px initial size). */
const DESKTOP_QUERY = '(min-width: 64rem)'

/**
 * Desktop table of contents. The list is complete and every link works without
 * JS; after mount an IntersectionObserver marks the current section. Server and
 * first client render carry no current row, so there is no hydration difference.
 */
export function TocCard({ entries }: { entries: readonly TocEntry[] }) {
  const [current, setCurrent] = useState<string | null>(null)

  // False until the query has been read after mount, so a hidden card never observes.
  const [displayed, setDisplayed] = useState(false)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      setDisplayed(true)
      return undefined
    }
    const mq = window.matchMedia(DESKTOP_QUERY)
    const sync = () => setDisplayed(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    if (!displayed || typeof IntersectionObserver === 'undefined') return undefined
    try {
      const targets = entries
        .map((entry) => ({ id: entry.id, el: document.getElementById(entry.id) }))
        .filter((t): t is { id: string; el: HTMLElement } => t.el !== null)
      const update = () => {
        let next: string | null = null
        for (const t of targets) {
          if (t.el.getBoundingClientRect().top <= SPY_LINE_PX + 1) next = t.id
        }
        setCurrent((previous) => (previous === next ? previous : next))
      }
      const observer = new IntersectionObserver(update, {
        rootMargin: `-${SPY_LINE_PX}px 0px -65% 0px`,
      })
      for (const t of targets) observer.observe(t.el)
      update()
      return () => observer.disconnect()
    } catch {
      // A failed marker must never affect reading.
      return undefined
    }
  }, [entries, displayed])

  return (
    <Card asChild padding="md" className="flex flex-col gap-6">
      <nav aria-labelledby="post-toc-label">
        <p id="post-toc-label" className="uppercase tracking-wide">
          On this page
        </p>
        {/* Scroll box: always focusable (server markup cannot know it overflows). p-1.5 with
            negative margins leaves room for the 4px global outline inside the clip. */}
        <div
          role="region"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scroll container must be keyboard-scrollable when the list overflows (WCAG 2.1.1, axe scrollable-region-focusable)
          tabIndex={0}
          aria-label="Table of contents"
          className="mt-1.5 -mx-1.5 -mb-1.5 max-h-[25dvh] overflow-y-auto overscroll-contain p-1.5"
        >
          <TocList entries={entries} currentId={current} />
        </div>
      </nav>
    </Card>
  )
}
