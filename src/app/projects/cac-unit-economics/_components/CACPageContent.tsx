'use client'

import { ogImageUrl } from '@/lib/absolute-url'
import { TrendingUp, DollarSign, Target, Calculator } from 'lucide-react'
import { useTabQueryState } from '@/components/projects/use-tab-query-state'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import { TabSkeleton } from '@/components/projects/tab-skeleton'

import { ProjectPageLayout } from '@/components/projects/project-page-layout'
import { MetricsGrid } from '@/components/projects/metrics-grid'
import { SectionCard } from '@/components/ui/section-card'
import { ProjectJsonLd } from '@/components/seo/json-ld/project-json-ld'
import { cacMetrics } from '../data/constants'
import { formatCurrency } from '@/lib/data-formatters'
import { OverviewTab } from './OverviewTab'
import { ChannelsTab } from './ChannelsTab'
import { ProductsTab } from './ProductsTab'
import { StrategicImpact } from './StrategicImpact'
import { NarrativeSections } from './NarrativeSections'
import { DataProvenance } from '@/components/projects/shared/data-provenance'

const tabs = ['overview', 'channels', 'products'] as const

export default function CACUnitEconomics() {
  const { activeTab, timeframes, activeTimeframe, onTimeframeChange } = useTabQueryState(tabs)

  // Standardized metrics configuration using consistent data formatting
  const metrics = [
    {
      id: 'blended-cac',
      icon: DollarSign,
      label: 'Blended CAC',
      value: formatCurrency(cacMetrics.blendedCAC),
      subtitle: 'Cost to Acquire',
      variant: 'primary' as const,
    },
    {
      id: 'lifetime-value',
      icon: TrendingUp,
      label: 'Lifetime Value',
      value: formatCurrency(cacMetrics.averageLTV),
      subtitle: 'Average LTV',
      variant: 'primary' as const,
    },
    {
      id: 'ltv-cac-ratio',
      icon: Calculator,
      label: 'LTV:CAC',
      value: `${cacMetrics.ltv_cac_ratio.toFixed(1)}:1`,
      subtitle: 'Efficiency Ratio',
      variant: 'secondary' as const,
    },
    {
      id: 'payback-period',
      icon: Target,
      label: 'Payback',
      value: `${cacMetrics.paybackPeriod} mo`,
      subtitle: 'Payback Period',
      variant: 'primary' as const,
    },
  ]

  return (
    <>
      <ProjectJsonLd
        title="Customer Acquisition Cost Optimization"
        description="CAC optimization case study: acquisition cost cut 32% through partner-channel and unit-economics work, with a 3.6:1 LTV:CAC ratio and 8.4-month payback."
        slug="cac-unit-economics"
        image={ogImageUrl({
          title: 'Customer Acquisition Cost Optimization',
          subtitle: 'Revenue Operations Project',
          project: 'cac-unit-economics',
        })}
        category="Revenue Operations"
        datePublished="2025-11-19T00:00:00-06:00"
        dateModified="2026-05-06T00:00:00-06:00"
        tags={['CAC', 'Unit Economics', 'LTV', 'SaaS Metrics', 'Revenue Operations']}
      />
      <ProjectPageLayout
        title="Customer Acquisition Cost Optimization"
        description="Comprehensive CAC analysis and LTV:CAC ratio optimization that achieved 32% cost reduction through strategic partner channel optimization. Industry-benchmark 3.6:1 efficiency ratio with 8.4-month payback period across multi-tier SaaS products."
        tags={[
          { label: 'CAC Reduction: 32%', variant: 'primary' },
          { label: 'LTV:CAC Ratio: 3.6:1', variant: 'secondary' },
          { label: 'ROI Optimization', variant: 'primary' },
          { label: 'Unit Economics', variant: 'secondary' },
        ]}
        showTimeframes={true}
        timeframes={timeframes}
        activeTimeframe={activeTimeframe}
        onTimeframeChange={onTimeframeChange}
      >
        {/* Key Metrics using standardized MetricsGrid */}
        <DataProvenance variant="illustrative" className="mb-6" />
        <MetricsGrid metrics={metrics} columns={4} className="mb-8" />

        {/* Tab Content wrapped in SectionCard */}
        <SectionCard
          title="Analysis Details"
          description="Detailed breakdown of CAC optimization across channels and products"
          className="mb-8"
        >
          <TabStateBoundary fallback={<TabSkeleton />}>
            {activeTab === 'overview' && <OverviewTab />}
            {activeTab === 'channels' && <ChannelsTab />}
            {activeTab === 'products' && <ProductsTab />}
          </TabStateBoundary>
        </SectionCard>

        {/* Strategic Impact wrapped in SectionCard */}
        <SectionCard
          title="Strategic Impact"
          description="Business impact and strategic outcomes from CAC optimization initiatives"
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
