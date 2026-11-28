'use client'

import * as React from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CONTROL_HOVER, controlVariants } from '@/components/ui/control'
import { useKeyboardNavigation } from './keyboard-navigation'
import type { BackButtonProps } from '@/types/design-system'

/**
 * Standardized back link for the hard-coded project pages. It shares the back-link
 * hover role (CONTROL_HOVER.navText) with every other "Back to ..." link, plus the
 * motion nudge; the small control box (height, radius, padding) keeps the focus
 * outline where it was.
 */
export const BackButton = React.forwardRef<HTMLAnchorElement, BackButtonProps>(
  (
    { href, label = 'Back', className, showIcon = true, disabled = false, style, ...props },
    ref
  ) => {
    const linkRef = React.useRef<HTMLAnchorElement>(null)

    // Enhanced keyboard navigation
    const { handleKeyDown } = useKeyboardNavigation({
      onEnter: () => {
        if (!disabled && linkRef.current) {
          linkRef.current.click()
        }
      },
      preventDefault: false, // Let default link behavior work
    })

    return (
      <Link
        href={href}
        ref={(node) => {
          linkRef.current = node
          if (typeof ref === 'function') {
            ref(node)
          } else if (ref) {
            ref.current = node
          }
        }}
        className={cn(
          controlVariants({ size: 'sm' }),
          'inline-flex w-fit shrink-0 items-center justify-center gap-2 whitespace-nowrap px-3 has-[>svg]:px-2.5 text-sm font-medium transition duration-150 ease-out',
          CONTROL_HOVER.navText,
          CONTROL_HOVER.nudge,
          'focus-visible:translate-x-[-2px]',
          className
        )}
        style={style}
        onKeyDown={handleKeyDown}
        aria-label={`Navigate back: ${label}`}
        role="button"
        data-testid="back-button"
        {...props}
      >
        {showIcon && <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />}
        <span>{label}</span>
      </Link>
    )
  }
)

BackButton.displayName = 'BackButton'
