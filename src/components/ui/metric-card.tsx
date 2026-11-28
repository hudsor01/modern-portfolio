'use client'

import * as React from 'react'
import { cva } from 'class-variance-authority'
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card } from './card'
import { Skeleton } from './skeleton'
import type { MetricCardProps as DesignMetricCardProps } from '@/types/design-system'

const METRIC_TINT = {
  primary: 'border-primary/20',
  secondary: 'border-secondary/20',
  success: 'border-success/20',
  warning: 'border-warning/20',
  info: 'border-primary/20',
} as const

const METRIC_PADDING = { sm: 'sm', default: 'md', lg: 'lg' } as const

const iconVariants = cva('rounded-xl p-3 transition-colors duration-150 ease-out', {
  variants: {
    variant: {
      primary: 'bg-primary/10 text-primary',
      secondary: 'bg-secondary/10 text-secondary',
      success: 'bg-success/10 text-success',
      warning: 'bg-warning/10 text-warning-text',
      info: 'bg-primary/10 text-primary',
    },
  },
  defaultVariants: {
    variant: 'primary',
  },
})

const trendVariants = cva('inline-flex items-center gap-1.5 text-base font-semibold', {
  variants: {
    direction: {
      up: 'text-success',
      down: 'text-destructive',
      neutral: 'text-muted-foreground',
    },
  },
  defaultVariants: {
    direction: 'neutral',
  },
})

type MetricCardProps = DesignMetricCardProps & React.HTMLAttributes<HTMLDivElement>

function getTrendIcon(direction?: 'up' | 'down' | 'neutral') {
  switch (direction) {
    case 'up':
      return TrendingUp
    case 'down':
      return TrendingDown
    default:
      return Minus
  }
}

const MetricCard = React.forwardRef<HTMLDivElement, MetricCardProps>(
  (
    {
      className,
      variant,
      size,
      icon: Icon,
      label,
      value,
      subtitle,
      trend,
      animationDelay = 0,
      loading = false,
      ...props
    },
    ref
  ) => {
    const TrendIcon = getTrendIcon(trend?.direction)
    const trendDirection: 'up' | 'down' | 'neutral' = trend?.invert
      ? trend.direction === 'up'
        ? 'down'
        : trend.direction === 'down'
          ? 'up'
          : 'neutral'
      : (trend?.direction ?? 'neutral')
    const trendText =
      trend?.direction === 'up'
        ? 'Increase'
        : trend?.direction === 'down'
          ? 'Decrease'
          : 'No change'

    if (loading) {
      return (
        <Card
          ref={ref}
          padding={METRIC_PADDING[size ?? 'default']}
          className={cn('relative', METRIC_TINT[variant ?? 'primary'], className)}
          style={{ animationDelay: `${animationDelay}ms` }}
          {...props}
        >
          <div className="flex items-center justify-between mb-4">
            <Skeleton className="h-12 w-12 rounded-xl" />
            <Skeleton className="h-4 w-16" />
          </div>
          <Skeleton className="h-9 w-28 mb-2" />
          {subtitle && <Skeleton className="h-4 w-20" />}
          {trend && <Skeleton className="h-4 w-16 mt-2" />}
        </Card>
      )
    }

    return (
      <Card
        ref={ref}
        padding={METRIC_PADDING[size ?? 'default']}
        className={cn(
          'relative',
          METRIC_TINT[variant ?? 'primary'],
          'animate-fade-in-up',
          className
        )}
        style={{ animationDelay: `${animationDelay}ms` }}
        {...props}
      >
        {/* Card content */}
        <div className="relative">
          <div className="flex items-center justify-between mb-4">
            <div className={cn(iconVariants({ variant }))}>
              <Icon className="h-6 w-6" aria-hidden="true" />
            </div>
            <span
              data-slot="metric-label"
              className="text-xs font-semibold text-muted-foreground uppercase tracking-wider"
            >
              {label}
            </span>
          </div>

          <div className="space-y-1">
            <p
              data-slot="metric-value"
              className="text-3xl font-semibold leading-tight tracking-tight tabular-nums text-foreground"
            >
              {typeof value === 'number' ? value.toLocaleString() : value}
            </p>

            {subtitle && <p className="text-base text-muted-foreground">{subtitle}</p>}

            {trend && (
              <div
                data-slot="metric-trend"
                className={cn(trendVariants({ direction: trendDirection }))}
              >
                <TrendIcon className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">{trendText}</span>
                <span>{trend.value}</span>
                <span className="text-muted-foreground font-normal">{trend.label}</span>
              </div>
            )}
          </div>
        </div>
      </Card>
    )
  }
)

MetricCard.displayName = 'MetricCard'

export { MetricCard }
