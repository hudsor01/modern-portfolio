'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartLoadError } from '@/components/charts/chart-load-error'
import { safeLazy } from '@/lib/safe-lazy'
import { ChartContainer } from '@/components/ui/chart-container'

const RevenueOverviewChart = dynamic(
  safeLazy(
    () => import('./RevenueOverviewChart'),
    'RevenueOverviewChart',
    () => <ChartLoadError height="md" />
  ),
  {
    loading: () => <ChartSkeleton />,
    ssr: false,
  }
)

const OperationalMetricsChart = dynamic(
  safeLazy(
    () => import('./OperationalMetricsChart'),
    'OperationalMetricsChart',
    () => <ChartLoadError height="md" />
  ),
  {
    loading: () => <ChartSkeleton />,
    ssr: false,
  }
)

export function OverviewTab() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-12">
      {/* Revenue Overview */}
      <ChartContainer
        title="Revenue Performance Overview"
        description="Multi-channel revenue tracking with growth trends and target progress"
        caption="Multi-channel revenue performance tracking showing 34.2% YoY growth with consistent target outperformance"
        headingLevel={2}
        padding="lg"
        size="md"
      >
        <RevenueOverviewChart />
      </ChartContainer>

      {/* Operational Efficiency */}
      <ChartContainer
        title="Operational Efficiency Metrics"
        description="Key operational KPIs across sales, marketing, and partner channels"
        caption="Operational efficiency radar showing 89.7% average performance"
        headingLevel={2}
        padding="lg"
        size="md"
      >
        <OperationalMetricsChart />
      </ChartContainer>
    </div>
  )
}
