'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartContainer } from '@/components/ui/chart-container'

const CommissionStructureChart = dynamic(() => import('./CommissionStructureChart'), {
  loading: () => <ChartSkeleton height="sm" />,
  ssr: false,
})

const ROIOptimizationChart = dynamic(() => import('./ROIOptimizationChart'), {
  loading: () => <ChartSkeleton height="sm" />,
  ssr: false,
})

export function OverviewTab() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      {/* Commission Structure */}
      <ChartContainer
        title="Commission Structure & Payout Analysis"
        description="Tier-based commission optimization with automated calculations and performance tracking"
        caption="Commission tier structure showing earnings distribution and rate optimization across partner performance levels"
        size="sm"
      >
        <CommissionStructureChart />
      </ChartContainer>

      {/* ROI Optimization */}
      <ChartContainer
        title="ROI Optimization & Performance Impact"
        description="Commission ROI analysis showing investment efficiency across partner tiers"
        caption="Commission ROI optimization trends showing investment efficiency, revenue impact, and tier-based performance analysis across quarterly performance cycles"
        size="sm"
      >
        <ROIOptimizationChart />
      </ChartContainer>
    </div>
  )
}
