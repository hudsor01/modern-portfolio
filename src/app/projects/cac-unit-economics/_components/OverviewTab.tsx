'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartLoadError } from '@/components/charts/chart-load-error'
import { safeLazy } from '@/lib/safe-lazy'
import { ChartContainer } from '@/components/ui/chart-container'

const CACBreakdownChart = dynamic(
  safeLazy(() => import('./CACBreakdownChart'), 'CACBreakdownChart', ChartLoadError),
  {
    loading: () => <ChartSkeleton height="sm" />,
    ssr: false,
  }
)

const UnitEconomicsChart = dynamic(
  safeLazy(() => import('./UnitEconomicsChart'), 'UnitEconomicsChart', ChartLoadError),
  {
    loading: () => <ChartSkeleton height="sm" />,
    ssr: false,
  }
)

export function OverviewTab() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      {/* CAC Breakdown using standardized ChartContainer */}
      <ChartContainer
        title="Customer Acquisition Cost Breakdown by Channel"
        description="Strategic CAC analysis revealing certified partners acquire customers at $98 vs $289 for direct sales channels"
        caption="Partner channel CAC optimization: certified partners at $98 vs $289 for direct sales acquisition"
        size="sm"
      >
        <CACBreakdownChart />
      </ChartContainer>

      {/* Unit Economics using standardized ChartContainer */}
      <ChartContainer
        title="Unit Economics Performance Dashboard"
        description="LTV:CAC ratio trending from 2.8:1 to 4.0:1 through systematic partner optimization and payback period reduction strategies"
        caption="LTV:CAC ratio optimization achieving industry-benchmark 3.6:1+ efficiency through strategic partner channel management"
        size="sm"
      >
        <UnitEconomicsChart />
      </ChartContainer>
    </div>
  )
}
