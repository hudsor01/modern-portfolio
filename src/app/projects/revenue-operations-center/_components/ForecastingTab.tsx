'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartLoadError } from '@/components/charts/chart-load-error'
import { safeLazy } from '@/lib/safe-lazy'
import { ChartContainer } from '@/components/ui/chart-container'

const ForecastAccuracyChart = dynamic(
  safeLazy(
    () => import('./ForecastAccuracyChart'),
    'ForecastAccuracyChart',
    () => <ChartLoadError height="md" />
  ),
  {
    loading: () => <ChartSkeleton />,
    ssr: false,
  }
)

export function ForecastingTab() {
  return (
    <ChartContainer
      title="Revenue Forecasting & Accuracy Analysis"
      description="Predictive revenue modeling with confidence intervals and scenario planning"
      caption="Revenue forecasting accuracy analysis showing 96.8% average accuracy with predictive confidence intervals"
      headingLevel={2}
      padding="lg"
      size="md"
      className="mb-12"
    >
      <ForecastAccuracyChart />
    </ChartContainer>
  )
}
