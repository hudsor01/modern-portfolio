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
    <NarrativeStack layout="spacious">
      {/* Situation */}
      <NarrativeSection title="Situation" padding="lg">
        <NarrativeParagraph>
          When I was brought in to evaluate revenue diversification opportunities, I discovered the
          organization had zero infrastructure for partner-driven growth. The company was completely
          dependent on direct sales, missing significant revenue opportunities in an increasingly
          partnership-driven market. There was no formal program, no tracking mechanisms, and no way
          to leverage partner networks.
        </NarrativeParagraph>
        <NarrativeParagraph>
          Competitors were building extensive partner ecosystems while we were limited to our direct
          sales team's capacity. The lack of any channel program meant we couldn't scale
          efficiently, and potential partners had no clear path to engage with us—even when they
          approached us proactively.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task" padding="lg">
        <NarrativeParagraph>
          I was tasked with designing and building the company's first-ever enterprise partnership
          program from scratch—a greenfield initiative that would become a strategic revenue
          channel. My mandate included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Design a scalable partner program architecture with tiered commission structures',
            'Build automated onboarding workflows with compliance and training requirements',
            'Create real-time commission tracking with transparent calculation engine',
            'Develop comprehensive partner performance analytics and reporting',
            'Integrate with existing CRM, billing, and support systems',
            'Establish partner portal with self-service capabilities',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action" padding="lg" stack="loose">
        <NarrativeParagraph>
          I personally led the complete design and implementation of the partnership program,
          building every component from program strategy to technical infrastructure:
        </NarrativeParagraph>

        <NarrativeColumns>
          <FeatureCard title="Program Architecture I Designed">
            <BulletList
              variant="relaxed"
              items={[
                'Multi-tier partner classification with clear advancement criteria',
                'Automated onboarding with document verification and compliance checks',
                'Training and certification programs I developed and deployed',
                'Performance-based tier advancement algorithms I implemented',
                'Partner portal I built with self-service deal registration',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Technical Systems I Built">
            <BulletList
              variant="relaxed"
              items={[
                'Salesforce CRM integration for lead management and attribution',
                'Real-time commission calculation engine I designed from scratch',
                'Analytics dashboards with performance tracking and forecasting',
                'Automated payment processing and dispute resolution workflows',
                'API integrations connecting billing, support, and partner systems',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I managed the entire rollout process, from partner recruitment and training to technical
          go-live. The program launched in phases to validate each component before expanding
          capabilities.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" padding="lg" stack="loose">
        <NarrativeParagraph>
          The partnership program I built became a strategic revenue channel, fundamentally
          transforming the company's go-to-market approach and creating sustainable competitive
          advantage:
        </NarrativeParagraph>

        <ResultCardGrid layout="twoThenFour">
          <ResultCard value="47" label="Active Partners I Onboarded" variant="primary" />
          <ResultCard value="90%+" label="Process Automation I Achieved" variant="secondary" />
          <ResultCard value="35%" label="Revenue Growth from Partners" variant="accent" />
          <ResultCard value="15 Days" label="Average Onboarding Time" variant="primary" />
        </ResultCardGrid>

        <HeadedList
          heading="Additional Outcomes I Delivered:"
          list="indented"
          spaced
          items={[
            'Created new revenue stream that now accounts for 35% of total company revenue',
            'Reduced partner onboarding time from 6+ weeks to 15 days through automation, reducing it by at least 64%',
            'Established scalable infrastructure that can support 200+ partners',
            'Built partner satisfaction tracking with 4.7/5 average rating',
            'Eliminated manual commission disputes through transparent calculation engine',
          ]}
        />
      </NarrativeSection>
    </NarrativeStack>
  )
}
