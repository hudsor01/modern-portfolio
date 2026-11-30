'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartContainer } from '@/components/ui/chart-container'

const AttributionModelChart = dynamic(() => import('./AttributionModelChart'), {
  loading: () => <ChartSkeleton height="md" />,
  ssr: false,
})

const ChannelROIChart = dynamic(() => import('./ChannelROIChart'), {
  loading: () => <ChartSkeleton height="md" />,
  ssr: false,
})

export function OverviewTab() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      {/* Attribution Model Comparison */}
      <ChartContainer
        title="Attribution Model Performance Comparison"
        description="ML-driven data attribution vs traditional models, reaching 92.4% accuracy"
        caption="Attribution model performance comparison showing ML-driven model achieving 92.4% accuracy vs traditional approaches"
        headingLevel={2}
        size="md"
      >
        <AttributionModelChart />
      </ChartContainer>

      {/* Channel ROI Analysis */}
      <ChartContainer
        title="Cross-Channel ROI & Attribution Analysis"
        description="Multi-touch attribution revealing true channel performance and investment optimization"
        caption="Channel attribution vs ROI scatter analysis revealing optimal investment allocation and performance optimization opportunities"
        headingLevel={2}
        size="md"
      >
        <ChannelROIChart />
      </ChartContainer>
    </div>
  )
}
