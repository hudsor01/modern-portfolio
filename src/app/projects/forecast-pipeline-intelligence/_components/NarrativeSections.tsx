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
import { formatCurrency, formatPercentage } from '@/lib/data-formatters'

export function NarrativeSections() {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I was brought in to assess the revenue forecasting function, I discovered a critical
          problem: the organization was flying blind. Forecast accuracy was hovering around
          63%—essentially a coin flip—and deal slippage was rampant. The sales team would commit to
          quarterly numbers, but by quarter-end, 26% of committed deals had either pushed or fallen
          out entirely.
        </NarrativeParagraph>
        <NarrativeParagraph>
          The root cause was clear: forecasting was based on gut feel and rep optimism rather than
          data-driven signals. There was no early warning system for at-risk deals, no objective
          deal health scoring, and no way to predict which deals would actually close. With over
          4,200 deals in the pipeline representing {formatCurrency(12500000)} in potential revenue,
          the forecasting gap was costing millions in missed targets and misallocated resources.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was tasked with building an intelligent forecasting and pipeline intelligence system
          that would transform revenue prediction from art to science. My specific objectives
          included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Improve forecast accuracy from 63% to at least 90%',
            'Reduce deal slippage by at least 20% through early warning systems',
            'Build AI-powered deal health scoring using 50+ behavioral signals',
            'Create predictive close date modeling with high confidence intervals',
            'Develop real-time pipeline intelligence dashboards for executives',
            'Enable proactive intervention for at-risk deals before they slip',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive forecast intelligence platform from scratch,
          combining machine learning, behavioral analytics, and real-time data processing to create
          an early warning system for pipeline risk:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="AI/ML Systems I Built">
            <BulletList
              variant="compact"
              items={[
                'Deal health scoring engine analyzing 50+ engagement signals',
                'Predictive close date modeling using historical patterns',
                'Anomaly detection for sudden engagement drops',
                'Competitive threat assessment based on buyer behavior',
                'Champion strength scoring for deal progression prediction',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Pipeline Intelligence Features">
            <BulletList
              variant="compact"
              items={[
                'Real-time deal health dashboards with drill-down capability',
                'Automated early warning alerts for at-risk deals',
                'Executive forecasting dashboard with scenario planning',
                'Intervention recommendation engine for sales managers',
                'Historical accuracy tracking and model improvement loops',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the data science work to identify the most predictive signals, built the
          integration layer with Salesforce CRM, and designed the user experience for both
          individual reps and executives. The system was deployed in phases, starting with the
          largest deals to validate accuracy before scaling across the full pipeline.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The forecast intelligence system I built transformed pipeline management from reactive
          firefighting to proactive revenue optimization, delivering measurable improvements that
          exceeded every target:
        </NarrativeParagraph>

        <ResultCardGrid layout="four">
          <ResultCard
            value={formatPercentage(0.94)}
            label="Forecast Accuracy Achieved"
            variant="primary"
          />
          <ResultCard value="+31 pts" label="Accuracy Improvement" variant="secondary" />
          <ResultCard value="26% → 19%" label="Deal Slippage" variant="primary" />
          <ResultCard
            value={formatCurrency(12500000, { compact: true })}
            label="Revenue Protected"
            variant="secondary"
          />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Improved forecast accuracy from 63% to 94%—a 31 percentage point improvement',
            <>
              Reduced deal slippage from 26% to 19%—protecting {formatCurrency(12500000)} in
              committed revenue
            </>,
            'Detected 89% of at-risk deals 2-4 weeks before slippage would have occurred',
            'Enabled intervention success rate of 67% for deals flagged by the early warning system',
            'Reduced forecast review meetings from weekly 2-hour sessions to 30-minute exception-based reviews',
            'Gave executives real-time confidence in commit, best-case, and worst-case scenarios',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Forecasting Insights"
            list="relaxed"
            items={[
              'Buyer engagement patterns are more predictive than rep confidence—I now always prioritize behavioral data over subjective assessments',
              'Early warning effectiveness depends on actionability; alerts without intervention playbooks get ignored',
              'Model accuracy improves dramatically with feedback loops—I built in mechanisms for reps to confirm or dispute predictions',
            ]}
          />
          <HeadedList
            heading="Technical Insights"
            list="relaxed"
            items={[
              "Real-time data processing is essential—batch updates make predictions stale by the time they're actionable",
              'Explainable AI matters for adoption; I learned to show why a deal is flagged, not just that it is flagged',
              'Historical pattern matching outperforms pure ML for deal close prediction when you have rich CRM history',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that the best forecasting systems don't just predict—they enable
          intervention. The value isn't in knowing a deal will slip; it's in preventing the slip. I
          now design every analytics system with action enablement as the primary success metric.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
