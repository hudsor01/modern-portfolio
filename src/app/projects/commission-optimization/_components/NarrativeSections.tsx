'use client'

import { FeatureCard } from '@/components/projects/shared/feature-card'
import { ResultCard } from '@/components/projects/shared/result-card'
import {
  BulletList,
  HeadedList,
  NarrativeColumns,
  NarrativeParagraph,
  NarrativeSection,
  NarrativeStack,
  ResultCardGrid,
} from '@/components/projects/shared/narrative'
import { commissionMetrics } from '../data/constants'
import { formatCurrency, formatPercentage } from '@/lib/data-formatters'

export function NarrativeSections() {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I took ownership of commission operations, the organization was managing{' '}
          {formatCurrency(commissionMetrics.totalCommissionPool)} in annual partner commissions
          through manual processes that were creating significant friction. Finance spent 8.5 hours
          weekly on calculations, error rates were unacceptable, and partners were increasingly
          frustrated with payment delays and calculation disputes.
        </NarrativeParagraph>
        <NarrativeParagraph>
          The commission structure itself had become a strategic liability—static tiers weren't
          motivating top performers, dispute rates hit 3.8%, and we had zero visibility into which
          commission investments were actually driving revenue. Something had to change.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was tasked with completely transforming our commission operations—not just fixing the
          immediate problems, but building a system that would scale. My mandate was clear:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Eliminate manual calculation errors and reduce processing time by at least 60%',
            'Design commission structures that actively drive partner performance improvement',
            'Build real-time transparency to slash dispute rates below 2%',
            'Create analytics capabilities to measure and optimize commission ROI',
            'Automate tier adjustments based on actual performance data',
            'Deliver measurable partner satisfaction improvements within 6 months',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive commission optimization platform from scratch,
          architecting every component to address the specific pain points I'd identified:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Automation Engine I Built">
            <BulletList
              variant="compact"
              items={[
                'Real-time commission calculation engine achieving 99.8% accuracy',
                'Automated tier adjustment algorithms based on rolling performance metrics',
                'Dynamic incentive program management with A/B testing capabilities',
                'Integrated dispute resolution workflows with full audit trails',
                'Compliance monitoring and automated reporting',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Analytics & Optimization Layer">
            <BulletList
              variant="compact"
              items={[
                'ROI analysis dashboards for each commission tier and program',
                'Predictive models for partner performance and tier advancement',
                'Partner satisfaction tracking integrated with commission events',
                'Scenario modeling for commission structure optimization',
                'Executive reporting with actionable insights',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the integration with our CRM and finance systems, designed the
          stakeholder-specific dashboards, and trained the team on leveraging the new capabilities.
          The rollout was phased to minimize disruption while maximizing adoption.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The commission optimization system I built delivered transformational results across every
          metric we tracked:
        </NarrativeParagraph>

        <ResultCardGrid layout="three">
          <ResultCard
            value={formatCurrency(commissionMetrics.totalCommissionPool)}
            label="Annual Commission Pool Managed"
            variant="primary"
          />
          <ResultCard
            value={`+${formatPercentage(commissionMetrics.performanceImprovement / 100)}`}
            label="Partner Performance Improvement"
            variant="secondary"
          />
          <ResultCard
            value={formatPercentage(commissionMetrics.automationEfficiency / 100)}
            label="Automation Efficiency Achieved"
            variant="accent"
          />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Reduced commission processing time from 8.5 to 2.3 hours weekly (73% improvement)',
            'Decreased dispute rate from 3.8% to 1.2% through transparent real-time tracking',
            'Increased partner satisfaction scores by 19 points to 94.7%',
            'Improved calculation accuracy from 87.8% to 99.8%',
            'Generated $127K additional revenue through optimized incentive structures',
            'Achieved 4.2x average ROI across all commission tiers',
          ]}
        />

        <ResultCardGrid layout="fourSpaced">
          <ResultCard value="73%" label="Processing Time Reduction" variant="primary" />
          <ResultCard value="68%" label="Dispute Rate Reduction" variant="secondary" />
          <ResultCard value="99.8%" label="Calculation Accuracy" variant="accent" />
          <ResultCard value="94.7%" label="Partner Satisfaction" variant="primary" />
        </ResultCardGrid>
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Business Strategy Insights"
            list="relaxed"
            items={[
              'Commission structures are behavioral levers—small, targeted adjustments yield disproportionate performance changes',
              'Transparency in calculations builds more partner trust than higher rates; visibility reduces disputes faster than generosity',
              'Dynamic tier structures outperform static ones by 23% in partner engagement',
            ]}
          />
          <HeadedList
            heading="Technical Implementation Insights"
            list="relaxed"
            items={[
              'Real-time calculation engines require robust error handling and atomic rollback mechanisms—I learned this the hard way',
              "Automated audit trails aren't just for compliance—they're dispute resolution accelerators",
              'Performance optimization is critical at scale; I implemented caching strategies that reduced query times by 80%',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project reinforced my belief that commission optimization is both art and science.
          The most successful strategies I've implemented combine rigorous data analysis with deep
          understanding of what actually motivates partner behavior.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
