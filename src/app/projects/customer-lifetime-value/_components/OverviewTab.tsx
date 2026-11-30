'use client'

import dynamic from 'next/dynamic'
import { ChartSkeleton } from '@/components/charts/chart-skeleton'
import { ChartLoadError } from '@/components/charts/chart-load-error'
import { safeLazy } from '@/lib/safe-lazy'
import { ChartContainer } from '@/components/ui/chart-container'

const CLVPredictionChart = dynamic(
  safeLazy(() => import('./CLVPredictionChart'), 'CLVPredictionChart', ChartLoadError),
  {
    loading: () => <ChartSkeleton height="sm" />,
    ssr: false,
  }
)

const CLVTrendChart = dynamic(
  safeLazy(() => import('./CLVTrendChart'), 'CLVTrendChart', ChartLoadError),
  {
    loading: () => <ChartSkeleton height="sm" />,
    ssr: false,
  }
)

export function OverviewTab() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      {/* CLV Prediction Chart */}
      <ChartContainer
        title="CLV Prediction vs Actual Performance"
        description="BTYD model accuracy analysis showing 94.3% prediction success rate across customer segments"
        caption="Scatter plot showing BTYD model predictions vs actual CLV performance with 94.3% average accuracy"
        headingLevel={2}
        size="sm"
      >
        <CLVPredictionChart />
      </ChartContainer>

      {/* CLV Trend Analysis */}
      <ChartContainer
        title="CLV Trend Analysis & Forecasting"
        description="24-month predictive CLV trending with confidence intervals and seasonal adjustments"
        caption="CLV trend analysis with 24-month forecasting and confidence intervals using BTYD predictive modeling"
        headingLevel={2}
        size="sm"
      >
        <CLVTrendChart />
      </ChartContainer>
    </div>
  )
}
