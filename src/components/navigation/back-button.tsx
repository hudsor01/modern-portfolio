'use client'

import * as React from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CONTROL_HOVER, controlVariants } from '@/components/ui/control'
import type { BackButtonProps } from '@/types/design-system'

/**
 * Standardized back link for the hard-coded project pages: a plain Next Link, so it is
 * announced as a link and Enter follows it natively (once). Like every other "Back to ..."
 * link it rests in text-muted-foreground and hovers with CONTROL_HOVER.navText, plus the
 * motion nudge; the small control box (height, radius, padding) keeps the focus
 * outline where it was.
 */
export const BackButton = React.forwardRef<HTMLAnchorElement, BackButtonProps>(
  ({ href, label = 'Back', className, showIcon = true, style, ...props }, ref) => (
    <Link
      href={href}
      ref={ref}
      className={cn(
        controlVariants({ size: 'sm' }),
        'inline-flex w-fit shrink-0 items-center justify-center gap-2 whitespace-nowrap px-3 has-[>svg]:px-2.5 text-sm font-medium text-muted-foreground transition duration-150 ease-out',
        CONTROL_HOVER.navText,
        CONTROL_HOVER.nudge,
        'focus-visible:translate-x-[-2px]',
        className
      )}
      style={style}
      aria-label={`Navigate back: ${label}`}
      data-testid="back-button"
      {...props}
    >
      {showIcon && <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </Link>
  )
)

BackButton.displayName = 'BackButton'
