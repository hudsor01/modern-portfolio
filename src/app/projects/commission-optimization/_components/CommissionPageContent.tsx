'use client'

import { DollarSign, Percent, TrendingUp, Calculator } from 'lucide-react'
import { useTabQueryState } from '@/components/projects/use-tab-query-state'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import { TabSkeleton } from '@/components/projects/tab-skeleton'

import { ProjectPageLayout } from '@/components/projects/project-page-layout'
import { MetricsGrid } from '@/components/projects/metrics-grid'
import { ProjectJsonLd } from '@/components/seo/json-ld/project-json-ld'
import { ogImageUrl } from '@/lib/absolute-url'
import { commissionMetrics } from '../data/constants'
import { formatCurrency, formatPercentage } from '@/lib/data-formatters'
import { ProcessingMetrics } from './ProcessingMetrics'
import { OverviewTab } from './OverviewTab'
import { TiersTab } from './TiersTab'
import { IncentivesTab } from './IncentivesTab'
import { AutomationTab } from './AutomationTab'
import { NarrativeSections } from './NarrativeSections'
import type { MetricConfig } from '@/types/design-system'

const tabs = ['overview', 'tiers', 'incentives', 'automation'] as const

export default function CommissionOptimization() {
  const { activeTab, timeframes, activeTimeframe, onTimeframeChange } = useTabQueryState(tabs)

  // Standardized metrics configuration using design system types
  const metrics: MetricConfig[] = [
    {
      id: 'commission-pool',
      icon: DollarSign,
      label: 'Commission Pool',
      value: formatCurrency(commissionMetrics.totalCommissionPool),
      subtitle: 'Annual Management',
      variant: 'secondary',
    },
    {
      id: 'avg-rate',
      icon: Percent,
      label: 'Avg Rate',
      value: formatPercentage(commissionMetrics.averageCommissionRate / 100),
      subtitle: 'Commission Rate',
      variant: 'secondary',
    },
    {
      id: 'performance',
      icon: TrendingUp,
      label: 'Performance',
      value: `+${formatPercentage(commissionMetrics.performanceImprovement / 100)}`,
      subtitle: 'Improvement',
      variant: 'primary',
    },
    {
      id: 'automation',
      icon: Calculator,
      label: 'Automation',
      value: formatPercentage(commissionMetrics.automationEfficiency / 100),
      subtitle: 'Efficiency',
      variant: 'primary',
    },
  ]

  return (
    <>
      <ProjectJsonLd
        image={ogImageUrl({
          title: 'Commission & Incentive Optimization',
          subtitle: 'Revenue Operations Project',
          project: 'commission-optimization',
        })}
        title="Commission & Incentive Optimization"
        description="Commission optimization case study: automated commission tracking cut weekly processing from 8.5 to 2.3 hours and disputes 68%, with 99.8% calculation accuracy."
        slug="commission-optimization"
        category="Revenue Operations"
        datePublished="2025-11-19T00:00:00-06:00"
        dateModified="2026-05-06T00:00:00-06:00"
        tags={['Commission Management', 'Partner Incentives', 'Compensation', 'Sales Operations']}
      />
      <ProjectPageLayout
        title="Commission & Incentive Optimization"
        description="Advanced commission management and partner incentive optimization platform managing $254K+ commission structures. Automated tier adjustments with 23% average commission rate optimization and ROI-driven compensation strategy delivering 34.2% performance improvement and 87.5% automation efficiency."
        tags={[
          {
            label: `Commission Pool: ${formatCurrency(commissionMetrics.totalCommissionPool)}`,
            variant: 'primary',
          },
          {
            label: `Avg Rate: ${formatPercentage(commissionMetrics.averageCommissionRate / 100)}`,
            variant: 'secondary',
          },
          {
            label: `Performance: +${formatPercentage(commissionMetrics.performanceImprovement / 100)}`,
            variant: 'primary',
          },
          {
            label: `Automation: ${formatPercentage(commissionMetrics.automationEfficiency / 100)}`,
            variant: 'secondary',
          },
        ]}
        showTimeframes={true}
        timeframes={timeframes}
        activeTimeframe={activeTimeframe}
        onTimeframeChange={onTimeframeChange}
      >
        {/* Standardized Key Metrics Grid */}
        <MetricsGrid metrics={metrics} columns={4} className="mb-8" />

        {/* Processing Metrics */}
        <ProcessingMetrics />

        {/* Tab Content */}
        <TabStateBoundary fallback={<TabSkeleton />}>
          {activeTab === 'overview' && <OverviewTab />}
          {activeTab === 'tiers' && <TiersTab />}
          {activeTab === 'incentives' && <IncentivesTab />}
          {activeTab === 'automation' && <AutomationTab />}
        </TabStateBoundary>

        {/* Professional Narrative Sections */}
        <NarrativeSections />
      </ProjectPageLayout>
    </>
  )
}
