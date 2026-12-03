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

export function NarrativeSections() {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I took ownership of growth analytics, I discovered the organization was flying blind
          on customer acquisition economics. CAC calculations were inconsistent across
          teams—marketing, sales, and finance each had different methodologies, leading to
          conflicting optimization strategies. There was no systematic tracking of payback periods
          or lifetime value relationships, and pricing strategies weren't aligned with acquisition
          cost realities.
        </NarrativeParagraph>
        <NarrativeParagraph>
          Rising competition was driving up acquisition costs across all channels, and there was
          increasing pressure to achieve profitability. Without visibility into true unit economics,
          we were essentially guessing which channels were sustainable and which were destroying
          value. Investor reporting lacked standardized metrics, and there was no early warning
          system for CAC inflation.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was tasked with building a comprehensive unit economics analytics platform that would
          become the foundation for sustainable growth strategy. My specific objectives included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Establish standardized CAC calculation methodology across all acquisition channels',
            'Build cohort-based LTV analysis with predictive modeling capabilities',
            'Create payback period tracking with channel and segment-specific benchmarks',
            'Develop LTV:CAC ratio optimization to achieve industry-leading benchmarks',
            'Enable real-time channel performance monitoring with automated alerting',
            'Build scenario modeling for pricing and acquisition strategy decisions',
            'Reduce time-to-insight for unit economics analysis from weeks to days',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive unit economics analytics platform from scratch,
          providing real-time visibility into CAC, LTV, and payback metrics with sophisticated
          segmentation and optimization capabilities:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Unit Economics Framework I Built">
            <BulletList
              variant="compactMuted"
              items={[
                'Standardized CAC calculation methodology I enforced across all teams',
                'Cohort-based LTV analysis with predictive modeling and confidence intervals',
                'Payback period tracking with channel and segment-specific benchmarks',
                'Contribution margin analysis and profitability modeling by segment',
                'LTV:CAC ratio optimization with automated industry benchmarking',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Optimization Tools">
            <BulletList
              variant="compactMuted"
              items={[
                'Real-time channel performance monitoring with proactive alerting',
                'Budget allocation optimization based on unit economics efficiency',
                'Scenario modeling for pricing and acquisition strategy decisions',
                'Automated insights and recommendations for CAC improvement',
                'Executive dashboards with investor-ready metrics and trend analysis',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the data standardization effort across marketing, sales, and finance
          teams, designed the calculation methodologies, and trained stakeholders on using unit
          economics to guide their decisions. The platform was deployed in phases to validate
          accuracy before scaling recommendations.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The unit economics optimization system I built enabled data-driven growth strategies that
          significantly improved acquisition efficiency and long-term profitability:
        </NarrativeParagraph>

        <ResultCardGrid layout="three">
          <ResultCard value="32%" label="CAC Reduction Achievement" variant="primary" />
          <ResultCard value="3.6:1" label="LTV:CAC Ratio Achieved" variant="secondary" />
          <ResultCard value="8.4 mo" label="Customer Payback Period" variant="primary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Reduced blended CAC from $247 to $168 through channel optimization I directed',
            'Achieved industry-leading LTV:CAC ratio of 3.6:1, exceeding the 3:1 benchmark for sustainable growth',
            'Improved customer payback period from 14.2 months to 8.4 months through pricing optimization I recommended',
            'Identified $890K in annual savings through elimination of unprofitable acquisition channels I flagged',
            'Increased overall contribution margin by 28% through better customer segment targeting',
            'Enabled data-driven pricing strategy that improved unit economics while maintaining growth',
            'Reduced time-to-insight for unit economics analysis from 2 weeks to 1 day',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Unit Economics Strategy"
            list="relaxed"
            items={[
              'Sustainable growth requires maintaining LTV:CAC ratios above 3:1 with payback periods under 12 months—I now enforce this as a hard constraint',
              'Channel-specific unit economics can vary by 200%+, making blended metrics dangerous for optimization decisions',
              'Customer segmentation significantly impacts unit economics; I learned to segment before optimizing',
              'Pricing decisions have exponential impact on unit economics—a 10% price increase often improves CAC payback by 20%+',
            ]}
          />
          <HeadedList
            heading="Implementation Success Factors"
            list="relaxed"
            items={[
              'Standardized calculation methodologies are essential—I now document and enforce definitions before building dashboards',
              'Real-time monitoring enables quick intervention before unit economics deteriorate significantly',
              'Cohort-based analysis provides more accurate LTV predictions than aggregate historical data—I learned to always use cohorts',
              'Executive visibility into unit economics drives more disciplined growth and investment decisions across the organization',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project reinforced my belief that sustainable growth is not about maximizing
          acquisition volume, but optimizing the efficiency and profitability of each customer
          acquired. I now make unit economics the north star for all growth initiatives I lead.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
