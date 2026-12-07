'use client'

import { Button } from '@/components/ui/button'
import { reloadPage } from '@/lib/chunk-recovery'
import { cn } from '@/lib/utils'
import { CHART_BOX } from './chart-skeleton'

/**
 * Shared ErrorBoundary fallback for lazily-loaded project charts.
 * Sized from CHART_BOX so it matches the skeleton. The Reload button is a
 * manual action and is not subject to the 10-minute auto-reload window.
 */
export function ChartLoadError({ height = 'sm' }: { height?: 'sm' | 'md' | 'lg' }) {
  return (
    <div
      className={cn(
        CHART_BOX[height],
        'flex flex-col items-center justify-center gap-3 px-4 text-center bg-destructive/10 rounded-lg border border-destructive/20'
      )}
    >
      <p>Failed to load chart</p>
      <Button variant="outline" size="sm" onClick={reloadPage}>
        Reload
      </Button>
    </div>
  )
}
