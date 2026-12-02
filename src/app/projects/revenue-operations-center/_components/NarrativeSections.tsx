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
          When I was brought in to lead revenue operations transformation, I inherited a chaotic
          environment where revenue data was scattered across 12 different systems with no single
          source of truth. Sales, marketing, and customer success operated in complete silos with
          misaligned metrics. Manual reporting consumed 25+ hours weekly across departments, and
          revenue forecasting accuracy was hovering below 75%.
        </NarrativeParagraph>
        <NarrativeParagraph>
          The organization couldn't see the complete customer journey from lead to retention,
          strategic decisions were delayed by weeks due to data accessibility issues, and process
          automation was essentially non-existent—creating massive scalability constraints as the
          company grew. Something fundamental had to change.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was charged with architecting and implementing a comprehensive Revenue Operations Center
          that would serve as the central hub for all revenue-related data, processes, and strategic
          decision-making. My mandate was clear:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Consolidate 12 disparate systems into a unified data platform with real-time integration',
            'Create 360-degree customer journey visibility from first touch to renewal',
            'Implement predictive revenue forecasting with accuracy above 90%',
            'Automate workflow orchestration for lead routing, follow-up, and reporting',
            'Build executive dashboards that enable real-time strategic decision-making',
            'Establish cross-functional alignment through standardized metrics and shared visibility',
            'Reduce manual reporting time by at least 60%',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive Revenue Operations Center from scratch, unifying all
          revenue-related functions into a single intelligent platform with advanced analytics and
          automation capabilities:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Unified Data Platform I Built">
            <BulletList
              variant="compact"
              items={[
                'Real-time data integration from 12 source systems with automated ETL pipelines',
                '360-degree customer journey tracking from first touch to renewal',
                'Unified revenue metrics and KPI standardization across all departments',
                'Advanced data validation and quality monitoring systems',
                'Role-based access controls and comprehensive data governance framework',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Intelligence & Automation Layer">
            <BulletList
              variant="compact"
              items={[
                'Predictive revenue forecasting using ML models I trained and deployed',
                'Automated workflow orchestration for lead routing and follow-up sequences',
                'Real-time performance monitoring with proactive alerting systems',
                'Executive dashboards with drill-down capabilities and insight generation',
                'Automated reporting that runs without human intervention',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the integration architecture, designed the cross-functional workflows,
          and managed the change management process to shift from siloed operations to unified
          revenue intelligence. The rollout was phased by department to build confidence before
          expanding capabilities.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The Revenue Operations Center I built transformed how the organization manages and
          optimizes revenue, delivering unprecedented visibility and efficiency across all revenue
          functions:
        </NarrativeParagraph>

        <ResultCardGrid layout="three">
          <ResultCard value="96.8%" label="Revenue Forecast Accuracy" variant="primary" />
          <ResultCard value="34.2%" label="YoY Revenue Growth" variant="secondary" />
          <ResultCard value="89.7%" label="Operational Efficiency Score" variant="primary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Improved revenue forecasting accuracy from 74% to 96.8% using my predictive analytics models',
            'Reduced manual reporting time by 78% through automated dashboard generation',
            'Increased lead-to-opportunity conversion rate by 31% through optimized routing algorithms',
            'Shortened sales cycle by 22 days average through process automation I implemented',
            'Achieved 34.2% YoY revenue growth, exceeding 25% target through data-driven optimization',
            'Improved customer retention rate by 18% through proactive churn prediction',
            'Enabled real-time decision making, reducing strategic planning cycles from weeks to days',
            'Created unified team alignment, improving cross-department collaboration scores by 45%',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Revenue Operations Strategy"
            list="relaxed"
            items={[
              'Unified data architecture is the absolute foundation of effective revenue operations—I learned to never compromise on this',
              'Cross-functional team alignment requires standardized metrics and shared visibility; politics disappear when everyone sees the same numbers',
              'Predictive analytics dramatically outperform traditional forecasting—I now default to ML models for any forecasting need',
              'Process automation scales human expertise and reduces operational overhead; I automate everything I can',
            ]}
          />
          <HeadedList
            heading="Implementation Excellence"
            list="relaxed"
            items={[
              'Data governance must be established before building analytics layers—I learned this the hard way',
              'User adoption requires intuitive interfaces and immediate value demonstration; I now show wins within the first week',
              'Phased rollout prevents disruption while building confidence in new systems',
              "Executive sponsorship and change management are critical for transformation success—technology alone won't drive adoption",
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that revenue operations is not just about technology—it's about
          creating a culture of data-driven decision making that permeates every aspect of the
          revenue organization. I now focus on people and processes as much as platforms in every
          RevOps engagement.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
