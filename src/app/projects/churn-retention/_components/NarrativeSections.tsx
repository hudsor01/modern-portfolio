'use client'

import { SectionCard } from '@/components/ui/section-card'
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
import { formatCurrency } from '@/lib/data-formatters'

interface NarrativeSectionsProps {
  revenueSaved: number
}

export function NarrativeSections({ revenueSaved }: NarrativeSectionsProps) {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation" padding="lg">
        <NarrativeParagraph>
          When I took ownership of partner success operations, I discovered we had a critical blind
          spot: partner churn was completely reactive. We were losing valuable partners without any
          advance warning, and by the time the retention team engaged, it was usually too late. With
          a growing partner base and significant revenue at stake, the reactive approach was costing
          us real money.
        </NarrativeParagraph>
        <NarrativeParagraph>
          High-value partners were leaving due to unaddressed concerns, retention efforts were
          costly and unfocused—targeting the wrong segments—and there was no understanding of churn
          patterns or leading indicators. Manual tracking was impossible at scale.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task" padding="lg">
        <NarrativeParagraph>
          I was tasked with building a predictive churn analysis system that would transform partner
          retention from reactive firefighting to proactive relationship management. My specific
          objectives included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Develop an early warning system that identifies at-risk partners 60-90 days before potential churn',
            'Build machine learning models achieving at least 85% prediction accuracy',
            'Create automated alert systems to trigger proactive interventions',
            'Enable segmented retention campaigns based on risk profiles and partner value',
            'Reduce overall churn rate by at least 15% within the first year',
            'Integrate with CRM and partner portals for 360-degree partner health visibility',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action" padding="lg">
        <NarrativeParagraph>
          I designed and built a comprehensive churn prediction and retention analytics platform
          from scratch, using machine learning algorithms and real-time data analysis:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Predictive Analytics I Built">
            <BulletList
              variant="compact"
              items={[
                'Machine learning models for churn probability scoring',
                'Real-time partner engagement tracking and anomaly detection',
                'Behavioral pattern analysis across transaction and engagement data',
                'Cohort analysis for retention curve optimization',
                'Predictive lifecycle modeling with 60-90 day advance warnings',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Retention Operations">
            <BulletList
              variant="compact"
              items={[
                'Automated alert system for at-risk partners I configured',
                'Segmented retention campaign workflows based on risk tier',
                'Partner health score monitoring with intervention triggers',
                'Success team task prioritization based on partner value and risk',
                'ROI tracking for retention initiatives',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the integration with CRM systems, partner portals, and communication
          platforms to provide a 360-degree view of partner health and automated intervention
          triggers. The rollout was phased by partner tier to validate accuracy before scaling.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" padding="lg" stack="loose">
        <NarrativeParagraph>
          The churn prediction system I built transformed partner retention from reactive
          firefighting to proactive relationship management, delivering measurable revenue impact:
        </NarrativeParagraph>

        <ResultCardGrid layout="four">
          <ResultCard value="23%" label="Churn Rate Reduction" variant="primary" />
          <ResultCard value="89%" label="Prediction Accuracy" variant="secondary" />
          <ResultCard
            value={formatCurrency(revenueSaved, { compact: true })}
            label="Revenue Saved from Retention"
            variant="accent"
          />
          <ResultCard value="67%" label="Success Rate of Interventions" variant="primary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Reduced partner churn rate from 14.2% to 10.9% quarterly',
            'Increased retention rate for high-value partners to 92%',
            'Achieved 67% success rate for at-risk partner interventions I designed',
            <>
              Saved {formatCurrency(revenueSaved, { compact: true })} in annual revenue through
              proactive retention
            </>,
            'Improved partner satisfaction scores by 18% through proactive outreach',
            'Reduced retention team workload by 34% through targeted interventions',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings" padding="lg">
        <NarrativeColumns>
          <HeadedList
            heading="Customer Success Insights"
            list="relaxed"
            items={[
              'Early engagement is 3x more effective than late-stage retention—I now prioritize prevention over cure',
              'Partners with declining engagement show churn intent 60-90 days before actual churn; I learned to trust the signals',
              'Personalized retention approaches significantly outperform generic campaigns—I segment everything now',
            ]}
          />
          <HeadedList
            heading="Technical Implementation Insights"
            list="relaxed"
            items={[
              'Real-time data processing is crucial for actionable churn predictions; batch processing is too slow',
              'Model accuracy improves significantly with multi-dimensional engagement data—I now collect everything',
              'Automated workflows reduce response time from days to hours; I automate every intervention trigger',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that retention is fundamentally about relationship health, not just
          transactional metrics. The most successful interventions I've designed address underlying
          business challenges rather than just engagement gaps.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Technologies Used */}
      <SectionCard title="Technologies Used" padding="lg">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            'React 19',
            'TypeScript',
            'Recharts',
            'Machine Learning',
            'Predictive Analytics',
            'Data Modeling',
            'Real-time Processing',
            'CRM Integration',
            'Behavioral Analytics',
            'Cohort Analysis',
            'Automation Workflows',
            'Customer Success',
          ].map((tech, index) => (
            <span
              key={index}
              className="bg-muted/50 text-muted-foreground px-3 py-2 rounded-lg text-sm text-center border border-border"
            >
              {tech}
            </span>
          ))}
        </div>
      </SectionCard>

      {/* Insights Section */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <SectionCard title="Key Insight" padding="md" className="bg-primary/5 border-border">
          <NarrativeParagraph>
            Partners with less than 3 months tenure show 2x higher churn risk. Focus onboarding
            efforts here.
          </NarrativeParagraph>
        </SectionCard>
        <SectionCard title="Opportunity" padding="md" className="bg-secondary/5 border-border">
          <NarrativeParagraph>
            Implementing proactive engagement for at-risk segments could reduce churn by up to 15%.
          </NarrativeParagraph>
        </SectionCard>
        <SectionCard title="Action Required" padding="md" className="bg-accent/5 border-border">
          <NarrativeParagraph>
            Schedule quarterly business reviews with top 20% of partners to maintain retention
            rates.
          </NarrativeParagraph>
        </SectionCard>
      </div>
    </NarrativeStack>
  )
}
