'use client'

import dynamicImport from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartContainer } from '@/components/ui/chart-container'
import { partnerProgramMetrics } from '@/data/partner-program-metrics'

const PartnerTierChart = dynamicImport(() => import('./PartnerTierChart'), {
  loading: () => <ChartSkeleton height="sm" />,
  ssr: false,
})
const RevenueContributionChart = dynamicImport(() => import('./RevenueContributionChart'), {
  loading: () => <ChartSkeleton height="sm" />,
  ssr: false,
})

// Read from the export PartnerTierChart plots. Importing it from the chart module
// instead would pull recharts into this chunk and defeat the dynamic import. The
// caption is rendered twice: prerendered (this tab is TabStateBoundary's fallback,
// while the chart is ssr: false) and again in the browser. The locale is fixed, so
// both copies read the same and neither depends on the visitor's locale.
const certifiedRevenue =
  partnerProgramMetrics.partnerTiers.find((t) => t.tier === 'Certified')?.revenueUsd ?? 0
const partnerTierCaption = `Certified partners drove $${certifiedRevenue.toLocaleString('en-US')} across ${partnerProgramMetrics.totals.transactions.toLocaleString('en-US')} transactions — legacy partners show the highest revenue per active partner`

export function OverviewTab() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <ChartContainer
        title="Partner Tier Performance Analysis"
        description="Revenue and ROI analysis across certified, legacy, and new partner tiers"
        caption={partnerTierCaption}
        size="sm"
      >
        <PartnerTierChart />
      </ChartContainer>

      <ChartContainer
        title="Channel Revenue Contribution"
        description="Partner revenue distribution following industry 80/20 performance rule"
        caption="Channel revenue distribution following the Pareto principle (80/20): the top partners generate 80% of revenue"
        size="sm"
      >
        <RevenueContributionChart />
      </ChartContainer>
    </div>
  )
}
