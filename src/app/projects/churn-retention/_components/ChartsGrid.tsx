'use client'

import dynamicImport from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartContainer } from '@/components/ui/chart-container'
import type { ChurnMonthView } from '@/lib/data-service/project-views'

const ChurnLineChart = dynamicImport(() => import('./ChurnLineChart'), {
  loading: () => <ChartSkeleton height="md" />,
  ssr: false,
})
const RetentionHeatmap = dynamicImport(() => import('./RetentionHeatmap'), {
  loading: () => <ChartSkeleton height="md" />,
  ssr: false,
})

type ChartsGridProps = {
  churnData: ChurnMonthView[]
}

export function ChartsGrid({ churnData }: ChartsGridProps) {
  return (
    <div className="space-y-8 mb-8">
      {/* Retention Heatmap */}
      <ChartContainer
        headingLevel={2}
        title="Partner Retention Patterns"
        description="Monthly retention rates by partner cohort"
        size="md"
      >
        <RetentionHeatmap data={churnData} />
      </ChartContainer>

      {/* Churn Trends */}
      <ChartContainer
        headingLevel={2}
        title="Churn Rate Trends"
        description="Historical churn rate analysis and projections"
        size="md"
      >
        <ChurnLineChart data={churnData} />
      </ChartContainer>
    </div>
  )
}
