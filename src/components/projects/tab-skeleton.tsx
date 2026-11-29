import { ChartSkeleton } from '@/components/charts/chart-skeleton'

/**
 * Placeholder for a project page's tab content: a heading bar over a large chart
 * box, so the area the tab will fill is reserved while it is browser-rendered
 * (see TabStateBoundary) or while a lazily-loaded tab chunk downloads.
 */
export function TabSkeleton() {
  return (
    <div aria-hidden="true" className="p-8 mb-12" data-slot="tab-skeleton">
      <div className="h-8 w-64 bg-muted animate-pulse rounded mb-4" />
      <ChartSkeleton height="lg" />
    </div>
  )
}
