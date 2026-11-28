/**
 * The one card chrome (D-05): rounded-card, border-border, bg-card,
 * text-card-foreground, shadow-sm. Hover only on clickable cards
 * (`variant="interactive"`; `lift` adds .hover-lift for whole-card links).
 * Padding: `stacked` for CardHeader/CardContent layouts, `none` for
 * edge-to-edge media, `sm`/`md`/`lg` = p-4/p-6/p-8. Never put an inline
 * `style` radius or padding on a Card: inline style beats the classes.
 */
import type * as React from 'react'
import { Slot as SlotPrimitive } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { CONTROL_HOVER } from './control'

const cardVariants = cva(
  'rounded-card border border-border bg-card text-card-foreground shadow-sm',
  {
    variants: {
      variant: {
        default: '',
        interactive: `transition duration-300 ease-out ${CONTROL_HOVER.card}`,
      },
      lift: { true: 'hover-lift', false: '' },
      padding: {
        stacked: 'flex flex-col gap-6 py-6',
        none: '',
        sm: 'p-4',
        md: 'p-6',
        lg: 'p-8',
      },
    },
    defaultVariants: { variant: 'default', lift: false, padding: 'stacked' },
  }
)

function Card({
  className,
  variant,
  lift,
  padding,
  asChild = false,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof cardVariants> & { asChild?: boolean }) {
  const Comp = asChild ? SlotPrimitive.Root : 'div'
  return (
    <Comp
      data-slot="card"
      className={cn(
        cardVariants({ variant: lift ? 'interactive' : variant, lift, padding }),
        className
      )}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        '@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6',
        className
      )}
      {...props}
    />
  )
}

// Polymorphic via `as` so consumers can render CardTitle as the correct
// semantic heading for the document outline (h2/h3/etc.) without forking
// the styling. Defaults to <div> for backwards compatibility with existing
// consumers that don't need a heading (e.g. dashboards, status panels).
type CardTitleProps<T extends React.ElementType = 'div'> = {
  as?: T
} & Omit<React.ComponentPropsWithoutRef<T>, 'as'>

function CardTitle<T extends React.ElementType = 'div'>({
  as,
  className,
  ...props
}: CardTitleProps<T>) {
  const Component = (as ?? 'div') as React.ElementType
  // Headings take size/weight/leading from the global h1-h6 rules; the
  // `leading-none font-semibold` utilities only apply to the non-heading div.
  const isHeading = typeof Component === 'string' && /^h[1-6]$/.test(Component)
  return (
    <Component
      data-slot="card-title"
      className={cn(!isHeading && 'leading-none font-semibold', className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-description"
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('px-6', className)} {...props} />
}

export { Card, cardVariants, CardHeader, CardTitle, CardDescription, CardContent }
