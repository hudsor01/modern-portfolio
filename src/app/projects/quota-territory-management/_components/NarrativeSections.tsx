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
import { formatCurrency, formatNumber } from '@/lib/data-formatters'

export function NarrativeSections() {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I took over territory and quota planning, I inherited a system that was failing sales
          reps and the business alike. Territory assignments were based on arbitrary geographic
          boundaries created years ago, with no consideration of actual market potential. Quota
          setting was a political process rather than a scientific one—top performers received
          ever-increasing quotas that eventually drove them out, while underperformers were
          protected with achievable targets.
        </NarrativeParagraph>
        <NarrativeParagraph>
          The results were predictable: quota attainment variance exceeded 32%, meaning some reps
          were crushing their numbers while others missed by wide margins. Sales turnover was 28%
          annually—largely driven by perceived quota unfairness. Territory coverage was inefficient,
          with some markets over-resourced while high-potential areas were neglected. With 47
          territories and {formatCurrency(8700000)} in revenue at stake, we needed a complete
          redesign.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was tasked with building an intelligent territory and quota management system that would
          replace politics with data, creating fair quotas and optimized territories. My specific
          objectives included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Reduce quota attainment variance from 32% to under 15%',
            'Improve territory revenue forecast accuracy by at least 25%',
            'Create fairness-first quota methodology with objective, defensible criteria',
            'Design optimal territory boundaries based on market potential and coverage',
            'Reduce sales rep turnover by addressing perceived quota inequity',
            'Enable what-if scenario planning for annual territory realignment',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive territory intelligence platform combining machine
          learning, geospatial analysis, and fairness algorithms. The system analyzed
          {formatNumber(2500000)} data points to create scientifically-optimized territories and
          quotas:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Territory Optimization I Built">
            <BulletList
              variant="compact"
              items={[
                'Market potential scoring using 50+ demographic and firmographic signals',
                'Geospatial clustering for optimal boundary design',
                'Travel time optimization for field rep coverage',
                'Account concentration analysis to balance workloads',
                'Historical performance attribution by territory',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Quota Setting Methodology">
            <BulletList
              variant="compact"
              items={[
                'Fairness-first algorithm weighing potential, history, and experience',
                'Regression models predicting territory revenue potential',
                'Rep ramp factor adjustments for tenure and role changes',
                'Seasonal adjustment based on historical patterns',
                'What-if scenario planning for leadership review',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the data science work, built the optimization algorithms, and designed
          the executive scenario planning interface. I also led change management with the sales
          leadership team, walking them through the methodology transparency that would help them
          defend quotas to their teams. The system was validated with the top 10 territories before
          full rollout.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The territory intelligence system I built transformed how the organization sets quotas and
          designs territories, creating measurable improvements in fairness, forecast accuracy, and
          sales team retention:
        </NarrativeParagraph>

        <ResultCardGrid layout="four">
          <ResultCard value="+28 pts" label="Forecast Accuracy Improvement" variant="primary" />
          <ResultCard value="32% → 11%" label="Quota Attainment Variance" variant="secondary" />
          <ResultCard
            value={formatCurrency(8700000, { compact: true })}
            label="Incremental Revenue"
            variant="primary"
          />
          <ResultCard value="28% → 10%" label="Sales Rep Turnover" variant="secondary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Improved territory revenue forecast accuracy from 64% to 92%—a 28 point improvement',
            'Reduced quota attainment variance from 32% to 11%—creating perceived fairness',
            <>
              Generated {formatCurrency(8700000)} in incremental revenue through optimized
              territories
            </>,
            <>
              Reduced sales rep turnover from 28% to 10%—saving {formatCurrency(2100000)} in
              recruiting costs
            </>,
            'Increased average territory efficiency by 23% through better boundary design',
            'Reduced planning cycle from 8 weeks to 3 weeks through scenario automation',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Territory Strategy Insights"
            list="relaxed"
            items={[
              'Perceived fairness matters as much as actual fairness—transparency in methodology is essential for sales buy-in',
              'Territory boundaries should follow market logic, not administrative convenience—geospatial optimization reveals hidden potential',
              'Quota setting should consider rep experience level—aggressive ramp expectations cause early attrition',
            ]}
          />
          <HeadedList
            heading="Technical Insights"
            list="relaxed"
            items={[
              'Clustering algorithms outperform manual boundary drawing for territory design—the data reveals patterns humans miss',
              'What-if scenario planning drives executive adoption—leaders want to explore options, not receive edicts',
              "Historical performance must be adjusted for market changes—past success doesn't predict future potential",
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that territory and quota planning is fundamentally about
          trust—sales teams need to believe the system is fair, even if they don't understand every
          algorithm. I now prioritize methodology transparency and change management as heavily as
          the data science itself.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
