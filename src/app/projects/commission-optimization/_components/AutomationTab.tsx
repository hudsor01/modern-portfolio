'use client'

import { Clock, Target, Award } from 'lucide-react'
import { SectionCard } from '@/components/ui/section-card'
import { MetricRow, MetricRowsCard } from '@/components/projects/shared/metric-rows-card'

export function AutomationTab() {
  return (
    <SectionCard
      title="Automated Commission Processing System"
      description="Real-time commission calculation and payout automation with 87.5% efficiency improvement"
      padding="lg"
      className="mb-12"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <MetricRowsCard
          icon={<Clock className="w-5 h-5 text-secondary" />}
          title="Processing Automation"
        >
          <MetricRow label="Processing Time:">2.3 hours</MetricRow>
          <MetricRow label="Previous Time:" tone="muted">
            8.5 hours
          </MetricRow>
          <MetricRow label="Time Savings:" tone="positive">
            73% faster
          </MetricRow>
        </MetricRowsCard>

        <MetricRowsCard
          icon={<Target className="w-5 h-5 text-secondary" />}
          title="Accuracy Metrics"
        >
          <MetricRow label="Calculation Accuracy:">99.8%</MetricRow>
          <MetricRow label="Previous Accuracy:" tone="muted">
            87.8%
          </MetricRow>
          <MetricRow label="Dispute Rate:">1.2%</MetricRow>
        </MetricRowsCard>

        <MetricRowsCard
          icon={<Award className="w-5 h-5 text-accent" />}
          title="Partner Satisfaction"
        >
          <MetricRow label="Satisfaction Score:">94.7%</MetricRow>
          <MetricRow label="Improvement:" tone="positive">
            +19%
          </MetricRow>
          <MetricRow label="Response Time:">&lt; 24 hours</MetricRow>
        </MetricRowsCard>
      </div>
    </SectionCard>
  )
}
