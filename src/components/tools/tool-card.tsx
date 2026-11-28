import Link from 'next/link'
import { ArrowRight, Calculator, ClipboardCheck, type LucideIcon } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { CONTROL_HOVER, controlVariants } from '@/components/ui/control'
import { cn } from '@/lib/utils'
import type { ToolEntry, ToolIcon } from '@/data/tools'

const ICONS: Record<ToolIcon, LucideIcon> = { Calculator, ClipboardCheck }

export function ToolCard({ tool }: { tool: ToolEntry }) {
  const Icon = ICONS[tool.icon]
  return (
    <Card
      asChild
      lift
      padding="md"
      className="group relative flex h-full flex-col lg:p-7 focus-within:border-primary/40"
    >
      <article>
        {/* Decorative duplicate of the card link: it sits above the stretched overlay (z-10) so the
          tile stays a real hover target, and navigates so a click or tap on the icon opens the tool.
          Hidden from assistive tech and the tab order; the named "Open tool" link below is the one. */}
        <Link
          href={tool.href}
          data-slot="tool-icon"
          aria-hidden="true"
          tabIndex={-1}
          className="relative z-10 mb-4 flex size-10 items-center justify-center rounded-xl bg-primary/8 text-primary"
        >
          <Icon className="size-5" aria-hidden="true" />
        </Link>
        <h2 className="look-h3 mb-3">{tool.name}</h2>
        <p className="text-base mb-5">{tool.summary}</p>
        <dl className="mb-6 space-y-4 border-t border-border pt-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
              You get
            </dt>
            <dd className="text-base text-foreground">{tool.outcome}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
              Takes
            </dt>
            <dd className="text-base text-foreground">{tool.effort}</dd>
          </div>
        </dl>
        {/* Visible text names the tool: it is the link text search engines read
          and the accessible name, so no aria-label is needed. */}
        <Link
          data-track="Tool Click"
          data-track-location="tools-hub"
          href={tool.href}
          className={cn(
            controlVariants({ size: 'lg', fit: 'min' }),
            "mt-auto inline-flex items-center justify-center gap-1.5 self-start bg-primary px-4 py-2 text-base font-semibold text-primary-foreground shadow-sm transition duration-300 ease-out after:absolute after:inset-0 after:content-['']",
            CONTROL_HOVER.primary
          )}
        >
          Open {tool.name}
          <ArrowRight
            className="size-4 transition-transform duration-300 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>
      </article>
    </Card>
  )
}
