import type * as React from 'react'
import { Slot as SlotPrimitive } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { CONTROL_HOVER, controlVariants } from './control'

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: cn('bg-primary text-primary-foreground', CONTROL_HOVER.primary),
        destructive: cn('bg-destructive text-white', CONTROL_HOVER.destructive),
        outline: cn('border bg-background shadow-xs', CONTROL_HOVER.outline),
        secondary: cn('bg-secondary text-secondary-foreground', CONTROL_HOVER.secondary),
        ghost: CONTROL_HOVER.outline,
        link: cn('text-primary underline-offset-4', CONTROL_HOVER.underline),
      },
      size: {
        default: cn(controlVariants({ size: 'md' }), 'px-4 py-2 has-[>svg]:px-3'),
        sm: cn(controlVariants({ size: 'sm' }), 'gap-1.5 px-3 has-[>svg]:px-2.5'),
        lg: cn(controlVariants({ size: 'lg' }), 'px-6 has-[>svg]:px-4'),
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? SlotPrimitive.Root : 'button'

  return (
    <Comp
      data-slot="button"
      {...(!asChild && { 'data-variant': variant, 'data-size': size })}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button }
