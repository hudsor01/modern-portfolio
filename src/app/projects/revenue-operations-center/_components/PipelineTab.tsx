'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartLoadError } from '@/components/charts/chart-load-error'
import { safeLazy } from '@/lib/safe-lazy'
import { ChartContainer } from '@/components/ui/chart-container'

const PipelineHealthChart = dynamic(
  safeLazy(
    () => import('./PipelineHealthChart'),
    'PipelineHealthChart',
    () => <ChartLoadError height="md" />
  ),
  {
    loading: () => <ChartSkeleton />,
    ssr: false,
  }
)

export function PipelineTab() {
  return (
    <ChartContainer
      title="Pipeline Health & Velocity Analysis"
      description="Real-time pipeline tracking with stage progression and bottleneck identification"
      caption="Pipeline stage analysis showing 92.4% overall health score with optimized velocity and conversion tracking"
      headingLevel={2}
      padding="lg"
      size="md"
      className="mb-12"
    >
      <PipelineHealthChart />
    </ChartContainer>
  )
}
