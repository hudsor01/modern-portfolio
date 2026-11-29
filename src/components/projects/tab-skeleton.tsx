import { ChartSkeleton } from '@/components/charts/chart-skeleton'

/**
 * Placeholder for a lazily-loaded tab (revenue-operations-center's non-default tabs)
 * while its chunk downloads: a heading bar over a large chart box, so the area the
 * tab will fill stays reserved.
 */
export function TabSkeleton() {
  return (
    <div aria-hidden="true" className="p-8 mb-12" data-slot="tab-skeleton">
      <div className="h-8 w-64 bg-muted animate-pulse rounded mb-4" />
      <ChartSkeleton height="lg" />
    </div>
  )
}
