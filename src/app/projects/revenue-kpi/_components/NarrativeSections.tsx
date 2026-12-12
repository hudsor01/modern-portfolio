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
import { formatCurrency } from '@/lib/data-formatters'

interface NarrativeSectionsProps {
  totalRevenue: number
}

export function NarrativeSections({ totalRevenue }: NarrativeSectionsProps) {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I joined the revenue operations team, I inherited a data chaos problem. The
          organization was experiencing explosive growth—we were on track for 432%
          year-over-year—but our revenue data was scattered across 5 different systems with no
          single source of truth. Leadership was making million-dollar decisions based on
          spreadsheets that were already outdated by the time they hit their inbox.
        </NarrativeParagraph>
        <NarrativeParagraph>
          Manual reporting was consuming 15 hours weekly from my team, and the reports often
          contained discrepancies that eroded trust. We couldn't track real-time partner
          performance, couldn't identify growth opportunities until it was too late, and revenue
          forecasting was an exercise in frustration. With {formatCurrency(totalRevenue)} in annual
          revenue at stake, we needed a complete transformation.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was given the mandate to build a unified revenue intelligence platform that would become
          the single source of truth for the entire organization. My specific objectives included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Consolidate data from CRM, billing, and partner management platforms into real-time dashboards',
            'Reduce manual reporting time by at least 50%',
            'Improve revenue forecasting accuracy from 82% to 90%+',
            'Enable self-service analytics for executives and managers',
            'Create automated alerting for KPI threshold breaches',
            'Build role-based access controls to protect sensitive revenue data',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive revenue KPI dashboard using React, TypeScript, and
          Recharts, architecting the entire data pipeline from source systems to executive-facing
          visualizations:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Technical Implementation">
            <BulletList
              variant="compact"
              items={[
                'Built real-time data integration layer connecting 5 source systems',
                'Developed automated revenue calculation engine with validation rules',
                'Created interactive visualizations with drill-down to transaction level',
                'Implemented responsive design for desktop, tablet, and mobile access',
                'Deployed role-based access controls with audit logging',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Business Features">
            <BulletList
              variant="compact"
              items={[
                'Partner performance tracking with automated rankings',
                'Commission tier analysis with optimization recommendations',
                'Revenue trend analysis with 12-month projections',
                'Automated alert system for KPI threshold breaches',
                'One-click executive summary reports',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the stakeholder interviews to understand each role's needs, designed the
          data architecture, built the core components, and managed the change management process.
          The platform went live in phases, starting with the executive team and rolling out to
          regional managers.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The revenue KPI dashboard I built transformed how the organization manages and optimizes
          partner relationships, delivering measurable improvements across every metric we tracked:
        </NarrativeParagraph>

        <ResultCardGrid layout="three">
          <ResultCard
            value={formatCurrency(4200000)}
            label="Partner Revenue Managed"
            variant="primary"
          />
          <ResultCard value="94%" label="Forecast Accuracy Achieved" variant="secondary" />
          <ResultCard value="67%" label="Reduction in Manual Reporting" variant="primary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Increased partner productivity by 28% through improved performance visibility',
            'Reduced revenue forecasting variance from 18% to 6%',
            'Accelerated decision-making from weeks to hours with real-time data access',
            'Improved partner satisfaction scores by 22% through transparent reporting',
            'Identified that top 20% of partners drive 67% of revenue—enabling focused investment',
            'Saved the team 10 hours weekly in manual reporting time',
            'Reporting time fell from 15 to 5 hours a week',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Strategic Insights"
            list="relaxed"
            items={[
              'Real-time visibility into revenue metrics is non-negotiable for agile business operations—batch reporting is a competitive disadvantage',
              'Partner performance data reveals optimization opportunities invisible in traditional reports; patterns emerge at scale',
              'Executive adoption skyrockets when dashboards provide actionable insights, not just data dumps',
            ]}
          />
          <HeadedList
            heading="Technical Insights"
            list="relaxed"
            items={[
              'Modular chart components enable rapid iteration—I can customize views for new stakeholders in hours, not weeks',
              'Data consistency validation is essential when integrating multiple systems; I learned to trust but verify',
              'Performance optimization becomes critical at scale; I implemented caching that reduced dashboard load times by 70%',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project reinforced my belief that the most impactful features aren't the most
          technically complex—they're the ones that directly address specific business pain points
          and enable immediate action. I now apply this principle to every system I build.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
