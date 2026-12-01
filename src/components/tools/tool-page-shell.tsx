import { Navbar } from '@/components/layout/navbar'
import { ToolBreadcrumb } from '@/components/tools/tool-breadcrumb'
import type { TrailItem } from '@/data/tools'
import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

// The tools hub and both tool pages share this frame. `children` is the sole
// child of <main>, so a page's own element list reaches the RSC payload as one
// flat array, exactly as when the page rendered <main> itself.
export function ToolPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main
        id="main-content"
        tabIndex={-1}
        className={cn('max-w-5xl mx-auto px-6 lg:px-8', SECTION_RHYTHM.top)}
        data-rhythm="top"
      >
        {children}
      </main>
    </div>
  )
}

// Breadcrumb + the page's own h1 and intro (single elements, never children, so
// the header's child list keeps the same shape as before).
export function ToolPageHeader({
  trail,
  className,
  heading,
  intro,
}: {
  trail: readonly TrailItem[]
  className: string
  heading: ReactNode
  intro: ReactNode
}) {
  return (
    <header className={className}>
      <ToolBreadcrumb trail={trail} />
      {heading}
      {intro}
    </header>
  )
}
