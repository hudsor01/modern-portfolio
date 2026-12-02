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
          When I inherited the partner operations function, I discovered a dangerous blind spot: we
          had 47 partners driving {formatPercentage(0.832)} of total revenue, but we had no
          systematic way to measure, compare, or optimize their performance. Partner investments
          were made based on relationship history rather than data. Some partners consumed
          significant resources while delivering minimal returns, while high-performers were
          under-supported.
        </NarrativeParagraph>
        <NarrativeParagraph>
          The lack of visibility was causing real business problems. We couldn't identify which
          partners deserved tier upgrades, which needed intervention, or where to focus enablement
          resources. Partner satisfaction was declining because top performers felt undervalued, and
          revenue concentration risk was invisible—we didn't even know that 5 partners were driving
          80% of channel revenue until I started digging into the data.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was tasked with building a comprehensive partner intelligence platform that would
          provide complete visibility into partner performance, enable data-driven investment
          decisions, and optimize the partner program for maximum ROI. My specific objectives
          included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Create real-time visibility into partner performance across all tiers',
            'Build ROI-based partner tiering with objective advancement criteria',
            'Identify the top-performing partners driving 80% of revenue (Pareto analysis)',
            'Develop early warning systems for underperforming or at-risk partners',
            'Enable resource allocation optimization based on partner potential',
            'Achieve partner win rate improvements of at least 10% through better enablement targeting',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a partner performance intelligence platform that transformed how we
          manage, measure, and optimize partner relationships. The system combined real-time
          analytics with strategic planning capabilities:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Analytics I Built">
            <BulletList
              variant="compact"
              items={[
                'Partner ROI calculator with full cost attribution',
                'Win rate analysis by tier, segment, and deal type',
                'Revenue contribution tracking with Pareto visualization',
                'Sales cycle analysis comparing partner vs. direct channels',
                'Partner health scoring based on engagement and performance',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Strategic Features">
            <BulletList
              variant="compact"
              items={[
                'Tier advancement recommendations based on objective criteria',
                'Resource allocation optimization by partner potential',
                'Early warning alerts for declining engagement or performance',
                'Competitive benchmarking against industry standards',
                'Executive dashboards with drill-down to individual partners',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the data integration effort, connecting CRM, billing, and partner portal
          data into a unified analytics layer. I designed the tier scoring methodology, built the
          ROI calculation engine, and created the executive reporting framework. The platform
          launched with the top 20 partners and expanded to all 47 within 60 days.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The partner intelligence platform I built transformed channel management from
          relationship-driven to data-driven, delivering measurable improvements across every
          dimension of partner performance:
        </NarrativeParagraph>

        <ResultCardGrid layout="four">
          <ResultCard value={formatPercentage(0.832)} label="Partner Win Rate" variant="primary" />
          <ResultCard
            value={formatCurrency(904387, { compact: true })}
            label="Partner Revenue"
            variant="secondary"
          />
          <ResultCard value="4.7x" label="Quick Ratio Achieved" variant="primary" />
          <ResultCard value="80/20" label="Pareto Optimized" variant="secondary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            <>
              Achieved {formatPercentage(0.832)} win rate for partner channel—18 points above
              industry average (65-75%)
            </>,
            'Identified top 5 partners driving 80% of partner revenue, enabling focused investment',
            'Improved certified partner revenue contribution by 63% through targeted enablement',
            'Reduced partner churn by 22% through early warning interventions',
            'Optimized resource allocation, saving 15 hours weekly on partner reporting',
            'Achieved 4.7x quick ratio—exceeding SaaS benchmark of 4.0x',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Partner Strategy Insights"
            list="relaxed"
            items={[
              'The Pareto principle (80/20) applies universally to partner programs—focusing on top performers yields disproportionate returns',
              'Partner tier should reflect ROI potential, not just revenue—I now weight margin and deal velocity in tier scoring',
              'Early warning systems prevent partner churn far more effectively than reactive retention efforts',
            ]}
          />
          <HeadedList
            heading="Technical Insights"
            list="relaxed"
            items={[
              'Unified data architecture is essential—partner data scattered across systems makes performance analysis impossible',
              'Real-time dashboards drive adoption; static reports get ignored by busy channel managers',
              'Visualization matters—Pareto charts and tier comparisons communicate insights that tables cannot',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that partner programs succeed or fail based on measurement rigor.
          You can't optimize what you don't measure, and most organizations under-invest in partner
          analytics. I now treat partner intelligence as a core competency, not a reporting
          function.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
