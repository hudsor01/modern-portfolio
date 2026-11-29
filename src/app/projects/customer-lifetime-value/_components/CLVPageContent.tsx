'use client'

import { DollarSign, Brain, Users, Calendar } from 'lucide-react'
import { useTabQueryState } from '@/components/projects/use-tab-query-state'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import { TabSkeleton } from '@/components/projects/tab-skeleton'

import { ProjectPageLayout } from '@/components/projects/project-page-layout'
import { MetricsGrid } from '@/components/projects/metrics-grid'
import { SectionCard } from '@/components/ui/section-card'
import { ProjectJsonLd } from '@/components/seo/json-ld/project-json-ld'
import { ogImageUrl } from '@/lib/absolute-url'
import { formatCurrency, formatNumber, formatPercentage } from '@/lib/data-formatters'
import { clvMetrics } from '../data/constants'
import { OverviewTab } from './OverviewTab'
import { SegmentsTab } from './SegmentsTab'
import { PredictionsTab } from './PredictionsTab'
import { StrategicImpact } from './StrategicImpact'
import { NarrativeSections } from './NarrativeSections'

const tabs = ['overview', 'segments', 'predictions'] as const

export default function CustomerLifetimeValueAnalytics() {
  const { activeTab, timeframes, activeTimeframe, onTimeframeChange } = useTabQueryState(tabs)

  // Standardized metrics configuration using consistent data formatting
  const metrics = [
    {
      id: 'average-clv',
      icon: DollarSign,
      label: 'Average CLV',
      value: formatCurrency(clvMetrics.averageCLV, { compact: true }),
      subtitle: 'Predicted Value',
      variant: 'primary' as const,
    },
    {
      id: 'ml-accuracy',
      icon: Brain,
      label: 'ML Accuracy',
      value: formatPercentage(clvMetrics.predictionAccuracy / 100),
      subtitle: 'Model Performance',
      variant: 'secondary' as const,
    },
    {
      id: 'high-value-customers',
      icon: Users,
      label: 'High Value',
      value: formatNumber(clvMetrics.highValueCustomers),
      subtitle: 'Premium Customers',
      variant: 'primary' as const,
    },
    {
      id: 'forecast-horizon',
      icon: Calendar,
      label: 'Forecast',
      value: `${clvMetrics.forecastHorizon} mo`,
      subtitle: 'Prediction Window',
      variant: 'secondary' as const,
    },
  ]

  return (
    <>
      <ProjectJsonLd
        image={ogImageUrl({
          title: 'Customer Lifetime Value Analytics',
          subtitle: 'Revenue Operations Project',
          project: 'customer-lifetime-value',
        })}
        title="Customer Lifetime Value Analytics"
        description="Customer lifetime value case study: CLV models with 94.3% prediction accuracy; at-risk churn fell from 21% to 12.8% and marketing ROI rose 42%."
        slug="customer-lifetime-value"
        category="Predictive Analytics"
        datePublished="2025-11-19T00:00:00-06:00"
        dateModified="2026-05-06T00:00:00-06:00"
        tags={['CLV', 'Predictive Analytics', 'BTYD', 'Machine Learning', 'Customer Segments']}
      />
      <ProjectPageLayout
        title="Customer Lifetime Value Analytics"
        description="Advanced CLV analytics platform leveraging BTYD (Buy Till You Die) predictive modeling framework. Achieving 94.3% prediction accuracy through machine learning algorithms and real-time customer behavior tracking across 5 distinct customer segments."
        tags={[
          {
            label: `Prediction Accuracy: ${formatPercentage(clvMetrics.predictionAccuracy / 100)}`,
            variant: 'primary',
          },
          {
            label: `Avg CLV: ${formatCurrency(clvMetrics.averageCLV, { compact: true })}`,
            variant: 'secondary',
          },
          { label: 'Machine Learning', variant: 'primary' },
          { label: 'BTYD Framework', variant: 'secondary' },
        ]}
        showTimeframes={true}
        timeframes={timeframes}
        activeTimeframe={activeTimeframe}
        onTimeframeChange={onTimeframeChange}
      >
        {/* Key Metrics using standardized MetricsGrid */}
        <MetricsGrid metrics={metrics} columns={4} className="mb-8" />

        {/* Tab Content wrapped in SectionCard */}
        <SectionCard
          title="CLV Analytics"
          description="Comprehensive customer lifetime value analysis and insights"
          className="mb-8"
        >
          <TabStateBoundary fallback={<TabSkeleton />}>
            {activeTab === 'overview' && <OverviewTab />}
            {activeTab === 'segments' && <SegmentsTab />}
            {activeTab === 'predictions' && <PredictionsTab />}
          </TabStateBoundary>
        </SectionCard>

        {/* Strategic Impact wrapped in SectionCard */}
        <SectionCard
          title="Strategic Impact"
          description="Business impact and strategic outcomes from CLV optimization"
          className="mb-8"
        >
          <StrategicImpact />
        </SectionCard>

        {/* Professional Narrative Sections wrapped in SectionCard */}
        <SectionCard
          title="Project Narrative"
          description="Comprehensive case study following the STAR methodology"
        >
          <NarrativeSections />
        </SectionCard>
      </ProjectPageLayout>
    </>
  )
}
