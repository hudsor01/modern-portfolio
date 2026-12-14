import Link from 'next/link'
import type { ComponentProps } from 'react'
import { FOCUS_PROXY } from '@/components/ui/control'
import { cn } from '@/lib/utils'

/**
 * Classes for the Card that owns a CardLink: the hover group, the positioned
 * ancestor the link's overlay stretches over, and the focus outline. The outline
 * is drawn here through FOCUS_PROXY because the link's own outline is carved out
 * in globals.css (`[data-card-link]:focus-visible`).
 */
export const STRETCHED_CARD = cn('group relative', FOCUS_PROXY)

// The base `a { font-weight: regular }` rule would drop the heading's weight, so the link
// inherits it. The ::after covers the nearest positioned ancestor, which is the Card.
const CARD_LINK = "[font-weight:inherit] after:absolute after:inset-0 after:content-['']"

/**
 * The one link of a card: its text is the title and is the accessible name (never pass
 * aria-label), and its ::after covers the whole Card so the card is one click target.
 */
type CardLinkProps = Omit<ComponentProps<typeof Link>, 'aria-label' | 'aria-labelledby'>

export function CardLink({ className, ...props }: CardLinkProps) {
  return <Link data-card-link="" className={cn(CARD_LINK, className)} {...props} />
}
