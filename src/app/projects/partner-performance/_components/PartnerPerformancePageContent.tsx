'use client'

import { TrendingUp, Users, Target, DollarSign } from 'lucide-react'

import { ProjectPageLayout } from '@/components/projects/project-page-layout'
import { useTabQueryState } from '@/components/projects/use-tab-query-state'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import { TabSkeleton } from '@/components/projects/tab-skeleton'
import { MetricsGrid } from '@/components/projects/metrics-grid'
import { SectionCard } from '@/components/ui/section-card'
import { ProjectJsonLd } from '@/components/seo/json-ld/project-json-ld'
import { ogImageUrl } from '@/lib/absolute-url'
import { formatCurrency, formatNumber, formatPercentage } from '@/lib/data-formatters'
import { NarrativeSections } from './NarrativeSections'
import { OverviewTab } from './OverviewTab'
import { TiersTab } from './TiersTab'
import { TopPerformersTab } from './TopPerformersTab'
import { StrategicInsights } from './StrategicInsights'
import { DataProvenance } from '@/components/projects/shared/data-provenance'

// Real data based on CSV analysis: 83.2% win rate, $1.1M partner revenue
const partnerMetrics = {
  totalPartners: 47,
  activePartners: 34,
  partnerRevenue: 904387,
  partnerContribution: 83.2,
  winRate: 83.2,
  quickRatio: 4.7, // SaaS benchmark >4
}

const tabs = ['overview', 'tiers', 'top-performers'] as const

export default function PartnerPerformanceIntelligence() {
  const { activeTab, timeframes, activeTimeframe, onTimeframeChange } = useTabQueryState(tabs)

  // Standardized metrics configuration using consistent data formatting
  const metrics = [
    {
      id: 'partner-revenue',
      icon: DollarSign,
      label: 'Partner Revenue',
      value: formatCurrency(partnerMetrics.partnerRevenue, { compact: true }),
      subtitle: `${formatPercentage(partnerMetrics.partnerContribution / 100)} of Total Revenue`,
      variant: 'primary' as const,
    },
    {
      id: 'win-rate',
      icon: Target,
      label: 'Win Rate',
      value: formatPercentage(partnerMetrics.winRate / 100),
      subtitle: 'Partner Channel Efficiency',
      variant: 'secondary' as const,
    },
    {
      id: 'active-partners',
      icon: Users,
      label: 'Active Partners',
      value: formatNumber(partnerMetrics.activePartners),
      subtitle: `of ${formatNumber(partnerMetrics.totalPartners)} Total`,
      variant: 'primary' as const,
    },
    {
      id: 'quick-ratio',
      icon: TrendingUp,
      label: 'Quick Ratio',
      value: `${partnerMetrics.quickRatio}x`,
      subtitle: 'SaaS Benchmark: >4.0x',
      variant: 'secondary' as const,
    },
  ]

  return (
    <>
      <ProjectJsonLd
        image={ogImageUrl({
          title: 'Partner Performance Intelligence Case Study',
          subtitle: 'Revenue Operations Project',
          project: 'partner-performance',
        })}
        title="Partner Performance Intelligence"
        description="Partner performance case study: ROI-based tiering behind an 83.2% partner win rate, 63% more certified-partner revenue and a 4.7x quick ratio."
        slug="partner-performance"
        category="Revenue Operations"
        datePublished="2025-11-19T00:00:00-06:00"
        dateModified="2026-05-06T00:00:00-06:00"
        tags={['Partner Analytics', 'Channel Strategy', 'Revenue Operations', 'SaaS Metrics']}
      />
      <ProjectPageLayout
        title="Partner Performance Intelligence"
        description="Strategic channel analytics and partner ROI intelligence demonstrating 83.2% win rate across multi-tier partner ecosystem. Real-time performance tracking following industry-standard 80/20 partner revenue distribution."
        tags={[
          { label: `Channel ROI: ${partnerMetrics.quickRatio}x`, variant: 'primary' },
          {
            label: `Win Rate: ${formatPercentage(partnerMetrics.winRate / 100)}`,
            variant: 'secondary',
          },
          { label: 'Partner Intelligence', variant: 'primary' },
          { label: 'Revenue Operations', variant: 'secondary' },
        ]}
        showTimeframes={true}
        timeframes={timeframes}
        activeTimeframe={activeTimeframe}
        onTimeframeChange={onTimeframeChange}
      >
        {/* Key Metrics using standardized MetricsGrid */}
        <DataProvenance variant="derived" className="mb-6" />
        <MetricsGrid metrics={metrics} columns={4} className="mb-8" />

        {/* Tab Content wrapped in SectionCard */}
        <SectionCard
          title="Partner Performance Analysis"
          description="Comprehensive partner analytics and performance insights"
          className="mb-8"
        >
          <TabStateBoundary fallback={<TabSkeleton />}>
            {activeTab === 'overview' && <OverviewTab />}
            {activeTab === 'tiers' && <TiersTab />}
            {activeTab === 'top-performers' && <TopPerformersTab />}
          </TabStateBoundary>
        </SectionCard>

        {/* Strategic Insights */}
        <StrategicInsights
          winRate={partnerMetrics.winRate}
          quickRatio={partnerMetrics.quickRatio}
        />

        {/* Professional Narrative Sections - STAR Method */}
        <NarrativeSections />
      </ProjectPageLayout>
    </>
  )
}
