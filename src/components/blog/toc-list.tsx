import { ChevronDown } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { CONTROL_HOVER } from '@/components/ui/control'
import type { TocEntry } from '@/lib/blog-toc'
import { cn } from '@/lib/utils'

/**
 * The rows of a post's table of contents, shared by the desktop card and the
 * mobile disclosure. Every row reserves the 2px bar (transparent at rest), so
 * marking the current one changes colour only and never shifts layout. In-page
 * navigation like nav and breadcrumbs: no LINK_HIT_AREA, the full-width block
 * link is the target.
 */
export function TocList({
  entries,
  currentId,
}: {
  entries: readonly TocEntry[]
  currentId?: string | null
}) {
  return (
    <ol className="list-none">
      {entries.map((entry) => {
        const current = entry.id === currentId
        return (
          <li
            key={entry.id}
            className={cn('border-l-2', current ? 'border-primary bg-muted' : 'border-transparent')}
          >
            <a
              href={`#${entry.id}`}
              aria-current={current ? 'location' : undefined}
              className={cn(
                'block py-2 pl-3 pr-2 text-sm wrap-break-word',
                current ? 'text-foreground' : 'text-muted-foreground',
                CONTROL_HOVER.navText
              )}
            >
              {entry.text}
            </a>
          </li>
        )
      })}
    </ol>
  )
}

/** Mobile table of contents: a closed <details>, complete with JS off. */
export function TocDisclosure({ entries }: { entries: readonly TocEntry[] }) {
  return (
    <Card asChild padding="md" className="group">
      <details>
        <summary
          className={cn(
            'flex min-h-control-lg w-full cursor-pointer list-none items-center justify-between gap-2 text-(length:--font-size-base) font-normal leading-(--line-height-relaxed) text-muted-foreground [&::-webkit-details-marker]:hidden',
            CONTROL_HOVER.navText
          )}
        >
          <span className="uppercase tracking-wide">On this page</span>
          <ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <nav aria-label="Table of contents" className="mt-3">
          <TocList entries={entries} />
        </nav>
      </details>
    </Card>
  )
}
