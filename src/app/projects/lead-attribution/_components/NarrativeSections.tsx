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
          When I inherited the marketing analytics function, I discovered the team was operating
          with a fundamentally broken attribution model. Last-click attribution was giving all
          credit to the final touchpoint, completely undervaluing the awareness channels that were
          actually driving qualified leads into the funnel. With 8,743 monthly leads across 6
          primary channels and complex B2B buying journeys averaging 7.3 touchpoints, we were making
          million-dollar budget decisions based on incomplete data.
        </NarrativeParagraph>
        <NarrativeParagraph>
          The marketing team was essentially flying blind—budget decisions were based on intuition,
          cross-channel customer journeys were invisible, and there was no systematic way to measure
          the assisted conversion value of different initiatives. A $2.4M annual marketing budget
          deserved better.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was charged with building a multi-touch attribution system that would give marketing
          leadership complete visibility into which channels and touchpoints were actually driving
          qualified leads. My specific objectives were:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Replace last-click attribution with a weighted multi-touch model that credits the full journey',
            'Build cross-channel journey tracking to visualize complete customer paths',
            'Create assisted conversion analysis to measure influence beyond direct conversions',
            'Develop lead quality scoring that accounts for multi-touch interaction patterns',
            'Enable data-driven budget allocation recommendations based on true channel performance',
            'Reduce attribution reporting time from 8+ hours to under 30 minutes',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive multi-touch attribution system from scratch, tracking
          the complete customer journey and assigning weighted credit to each marketing touchpoint
          based on its actual influence on conversion:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Attribution Methodology I Developed">
            <BulletList
              variant="compact"
              items={[
                'Time-decay attribution model weighing recent touchpoints appropriately',
                'Cross-device and cross-channel journey tracking with identity resolution',
                'First-touch, last-touch, and linear attribution comparison framework',
                'Assisted conversion analysis with influence scoring algorithms',
                'Channel interaction and synergy effect measurement capabilities',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Analytics Platform Features">
            <BulletList
              variant="compact"
              items={[
                'Real-time conversion path visualization and journey analysis',
                'Channel performance benchmarking with ROI calculation engine',
                'Lead quality scoring based on journey patterns and engagement',
                'Budget allocation recommendations with impact modeling',
                'Cohort analysis and seasonal trend identification dashboards',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the integration with our marketing tech stack, designed the attribution
          weighting methodology, and trained the marketing team on leveraging the new insights for
          budget optimization. The rollout was phased to validate accuracy before scaling
          recommendations.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The multi-touch attribution model I built revolutionized marketing decision-making and
          enabled data-driven optimization that significantly improved both lead quality and
          conversion rates:
        </NarrativeParagraph>

        <ResultCardGrid layout="three">
          <ResultCard value="34%" label="Improvement in Marketing ROI" variant="primary" />
          <ResultCard
            value="$480K"
            label="Annual Budget Optimization Savings"
            variant="secondary"
          />
          <ResultCard value="29%" label="Increase in Lead-to-Customer Rate" variant="primary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Discovered that organic search assists 67% of paid search conversions—preventing a planned budget cut that would have cost us leads',
            "Proved email marketing's true contribution was 3.2x higher than last-click attribution showed—saving the channel from elimination",
            'Reduced cost-per-acquisition by 28% through optimized channel mix allocation',
            'Improved lead scoring accuracy by 41% by incorporating multi-touch interaction data',
            'Enabled attribution-based budget reallocation that increased qualified leads by 23%',
            'Reduced attribution reporting time from 8 hours to 15 minutes with automated dashboards',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Marketing Attribution Insights"
            list="relaxed"
            items={[
              'B2B customer journeys are significantly more complex than traditional models account for—I now assume at least 7 touchpoints',
              'Assisted conversions often have more total value than direct conversions in enterprise sales; I learned to prioritize influence over attribution',
              'Channel synergy effects can increase conversion rates by 40%+ when measured properly—this was the biggest hidden value I uncovered',
              'Time-decay attribution balances recency bias while crediting early-stage awareness efforts appropriately',
            ]}
          />
          <HeadedList
            heading="Implementation Insights"
            list="relaxed"
            items={[
              'Cross-device tracking requires careful privacy compliance—I built consent management into the foundation',
              'Attribution model choice significantly impacts budget allocation; I now test multiple models before recommending changes',
              "Real-time attribution dashboards enable agile campaign optimization that weekly reports can't achieve",
              'Data visualization is crucial for marketing teams to understand complex attribution concepts—I invest heavily in UX',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that attribution modeling is as much about organizational change
          management as it is about technical implementation. The key is building confidence in the
          data through transparent methodology and clear business impact— I now lead with outcomes,
          not algorithms.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
