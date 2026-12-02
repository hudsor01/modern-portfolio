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
          When I inherited the sales operations function, I discovered we were flying blind. The
          team was managing 847 active opportunities worth $14.2M in pipeline, but had no
          standardized way to track deal progression across our 4 distinct market segments. Sales
          velocity metrics were being calculated manually using inconsistent methodologies.
        </NarrativeParagraph>
        <NarrativeParagraph>
          Pipeline bottlenecks were only identified reactively—after deals had already stalled.
          Conversion rate analysis was limited to overall averages that hid critical
          segment-specific insights. Revenue forecasting was essentially guesswork, hovering around
          73% accuracy. We were leaving money on the table.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was charged with building a pipeline analytics system that would give our sales
          leadership real-time visibility into deal flow. My specific objectives were:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Create multi-stage funnel tracking with segment-specific conversion rate analysis',
            'Build real-time deal velocity calculations to identify slowdowns before they become stalls',
            'Develop automated bottleneck identification with proactive alerting',
            'Improve forecast accuracy from 73% to at least 85%',
            'Enable segment-based performance comparisons to optimize resource allocation',
            'Deliver actionable insights, not just dashboards full of data',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive deal funnel analytics system from scratch,
          integrating data from our CRM and building custom calculation engines for each key metric:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Analytics Framework I Built">
            <BulletList
              variant="compact"
              items={[
                'Multi-stage funnel tracking with conversion rate analysis at each gate',
                'Segment-based performance comparisons (Enterprise, Mid-Market, SMB, Partner)',
                'Real-time deal velocity calculations with trend detection',
                'Automated bottleneck identification with Slack alerting',
                'Historical performance benchmarking for forecast modeling',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Interactive Features">
            <BulletList
              variant="compact"
              items={[
                'Dynamic filtering by segment, stage, and deal size',
                'Drill-down capabilities from overview to individual deal',
                'Manager coaching tools with rep-level performance views',
                'Automated weekly reporting with AI-generated insights',
                'Mobile-optimized dashboards for field sales access',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the data integration effort, designed the visual funnel representations
          for faster pattern recognition, and trained sales managers on leveraging the new coaching
          insights. The rollout was phased by segment to validate accuracy before scaling.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The deal funnel analytics system I built transformed how we manage our pipeline and
          delivered measurable improvements:
        </NarrativeParagraph>

        <ResultCardGrid layout="two">
          <ResultCard value="27%" label="Overall Conversion Rate Improvement" variant="primary" />
          <ResultCard
            value="31 Days"
            label="Reduction in Average Sales Cycle"
            variant="secondary"
          />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Improved forecast accuracy from 73% to 89% through granular pipeline visibility',
            'Reduced deal stagnation in middle stages by 34% through proactive intervention triggers',
            'Discovered that SMB deals close 47% faster—enabling strategic resource reallocation',
            'Increased Enterprise segment conversion rate from 18% to 24%',
            'Reduced time-to-close for deals over $100K by 22 days average',
            'Enabled sales managers to coach 15% more effectively with data-driven conversation starters',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Sales Process Insights"
            list="relaxed"
            items={[
              'Different market segments require fundamentally different sales approaches and timelines—one size never fits all',
              'Pipeline stagnation patterns are predictable; I can now identify at-risk deals 2-3 weeks before they stall',
              'Sales velocity matters more than pure volume for revenue optimization',
              "Mid-funnel conversion rates are the highest leverage point—that's where I focus coaching resources",
            ]}
          />
          <HeadedList
            heading="Technical Implementation Insights"
            list="relaxed"
            items={[
              'Real-time data updates are crucial for actionable sales coaching—batch updates are too slow',
              'Segment-based views prevent "average" metrics from hiding critical performance variations',
              'Visual funnel representations enable faster pattern recognition than tabular data—by at least 3x',
              'Mobile accessibility dramatically increases adoption; our field reps use this daily now',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that the most valuable analytics features aren't the most
          sophisticated—they're the ones that enable quick decision-making in daily sales
          operations. Actionable beats impressive every time.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
