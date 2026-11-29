'use client'

import * as React from 'react'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { Card } from './card'

const sectionCardHeaderVariants = cva('flex flex-col space-y-2', {
  variants: {
    padding: {
      sm: 'mb-3',
      md: 'mb-4',
      lg: 'mb-6',
    },
  },
  defaultVariants: {
    padding: 'md',
  },
})

type HeadingLevel = 'h2' | 'h3' | 'h4' | 'h5' | 'h6'

interface SectionCardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'sm' | 'md' | 'lg'
  title: string
  description?: string
  children: React.ReactNode
  /**
   * Semantic heading element for the title. Defaults to `h2` because
   * SectionCard is the canonical wrapper for top-level page sections
   * directly under the page `<h1>`. Override when nesting (e.g. a
   * SectionCard inside another SectionCard should pass `as="h3"`).
   */
  as?: HeadingLevel
}

const SectionCard = React.forwardRef<HTMLDivElement, SectionCardProps>(
  ({ className, padding, title, description, children, as: Heading = 'h2', ...props }, ref) => {
    return (
      <Card
        ref={ref}
        padding={padding ?? 'md'}
        className={cn('flex flex-col', className)}
        {...props}
      >
        <div className={cn(sectionCardHeaderVariants({ padding }))}>
          <Heading>{title}</Heading>
          {description && <p>{description}</p>}
        </div>
        <div className="flex-1">{children}</div>
      </Card>
    )
  }
)

SectionCard.displayName = 'SectionCard'

export { SectionCard }
