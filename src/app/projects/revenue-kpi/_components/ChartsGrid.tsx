'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton, type ChartBoxSize } from '@/components/charts/chart-skeleton'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { YearOverYearData } from '@/types/analytics'

// Card-shaped placeholder mirroring the loaded chart card (Card padding md > space-y-4 >
// ChartHeader lines + CHART_BOX) so the box does not shift. Each bar takes the height of
// the real line box it stands in for (`h-lh` under the heading's / description's own type
// classes), so a type-scale change moves skeleton and loaded card together.
function ChartCardSkeleton({ size }: { size: ChartBoxSize }) {
  return (
    <Card padding="md" className="relative" aria-hidden="true">
      <div className="space-y-4">
        <div>
          <div className="font-sans text-lg font-semibold leading-snug">
            <Skeleton className="h-lh w-56 max-w-full" />
          </div>
          <div className="mt-1 text-base">
            <Skeleton className="h-lh w-72 max-w-full" />
          </div>
        </div>
        <ChartSkeleton height={size} />
      </div>
    </Card>
  )
}

// Disable SSR for chart components — they require DOM measurements (ResponsiveContainer)
// and produce width(-1)/height(-1) warnings during static generation
const RevenueBarChart = dynamic(() => import('./RevenueBarChart'), {
  ssr: false,
  loading: () => <ChartCardSkeleton size="md" />,
})
const RevenueLineChart = dynamic(() => import('./RevenueLineChart'), {
  ssr: false,
  loading: () => <ChartCardSkeleton size="md" />,
})
const TransactionVolumeChart = dynamic(() => import('./TransactionVolumeChart'), {
  ssr: false,
  loading: () => <ChartCardSkeleton size="sm" />,
})
const TopPartnersChart = dynamic(() => import('./TopPartnersChart'), {
  ssr: false,
  loading: () => <ChartCardSkeleton size="md" />,
})
const PartnerGroupPieChart = dynamic(() => import('./PartnerGroupPieChart'), {
  ssr: false,
  loading: () => <ChartCardSkeleton size="md" />,
})

type RevenueTrendDatum = {
  label: string
  revenue: number
}

type PartnerGroupDatum = {
  name: string
  value: number
}

type PartnerSeries = {
  name: string
  revenue: number
  tier?: string
}

type YearOverYearSeries = Pick<
  YearOverYearData,
  'year' | 'total_revenue' | 'total_transactions' | 'total_commissions'
>

type ChartsGridProps = {
  yearOverYearData: YearOverYearSeries[]
  revenueTrendData: RevenueTrendDatum[]
  topPartners: PartnerSeries[]
  partnerGroups: PartnerGroupDatum[]
}

/**
 * The grid with every chart still loading. Used as the Suspense fallback around
 * ChartsGrid (the `ssr: false` charts bail the whole grid out of the server HTML),
 * so the server HTML, the hydrated grid and the loaded grid share one layout.
 */
export function ChartsGridSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      <ChartCardSkeleton size="md" />
      <ChartCardSkeleton size="md" />
      <ChartCardSkeleton size="md" />
      <ChartCardSkeleton size="md" />
      <div className="lg:col-span-2">
        <ChartCardSkeleton size="sm" />
      </div>
    </div>
  )
}

export function ChartsGrid({
  yearOverYearData,
  revenueTrendData,
  topPartners,
  partnerGroups,
}: ChartsGridProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      {/* Revenue Trends */}
      <RevenueLineChart data={yearOverYearData} />

      {/* Revenue Distribution */}
      <RevenueBarChart data={revenueTrendData} />

      {/* Top Partners */}
      <TopPartnersChart partners={topPartners} />

      {/* Partner Distribution */}
      <PartnerGroupPieChart groups={partnerGroups} />

      {/* Transaction Volume */}
      <div className="lg:col-span-2">
        <TransactionVolumeChart data={yearOverYearData} />
      </div>
    </div>
  )
}
