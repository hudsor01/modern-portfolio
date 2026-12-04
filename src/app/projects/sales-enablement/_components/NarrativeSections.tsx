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
import { formatCurrency, formatPercentage, formatNumber } from '@/lib/data-formatters'

export function NarrativeSections() {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I assessed the sales organization's enablement capabilities, I found a team
          struggling to keep up with growth. We had {formatNumber(125)} sales professionals across
          multiple segments, but new hire ramp time averaged 9 months—far too long in a competitive
          market. Win rates had plateaued at 52%, and managers spent more time firefighting than
          coaching. The root cause was clear: there was no systematic approach to skill development,
          content management, or performance coaching.
        </NarrativeParagraph>
        <NarrativeParagraph>
          Training was ad-hoc and inconsistent. New hires received a week of classroom training and
          were then left to figure things out on their own. Sales content was scattered across 12
          different systems with no governance or version control—reps often used outdated materials
          without knowing it. Managers lacked coaching frameworks and spent their limited time on
          administrative tasks rather than developing their teams.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was tasked with building a comprehensive sales enablement platform that would accelerate
          new hire productivity, improve win rates, and enable systematic skill development across
          the entire sales organization. My specific objectives included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Reduce new hire ramp time from 9 months to under 5 months',
            'Improve overall win rates by at least 25%',
            'Create a centralized content library with governance and analytics',
            'Develop role-specific learning paths with competency assessments',
            'Build coaching frameworks and tools for sales managers',
            'Achieve at least 80% adoption rate for enablement resources within 90 days',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive sales enablement platform that transformed how the
          organization develops, enables, and coaches its sales team. The system combined learning
          management, content governance, and coaching analytics:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Learning & Development">
            <BulletList
              variant="compact"
              items={[
                'Role-specific learning paths with progressive skill building',
                'Interactive modules with video, quizzes, and simulations',
                'Competency assessments tied to performance milestones',
                'Certification programs for product and methodology expertise',
                'Peer learning community with gamification elements',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Content & Coaching">
            <BulletList
              variant="compact"
              items={[
                <>Centralized content library with {formatNumber(450)}+ resources</>,
                'Battle cards, case studies, and industry-specific playbooks',
                'Manager coaching dashboards with rep performance insights',
                'Call recording analysis and coaching recommendations',
                'One-on-one meeting templates and action tracking',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the content strategy, designed the learning path architecture, and built
          the coaching analytics framework. I worked closely with top performers to document their
          winning approaches, transforming tribal knowledge into scalable training. The platform
          launched in phases: onboarding first, then ongoing skill development, then manager
          enablement.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The sales enablement platform I built transformed how the organization develops its
          salesforce, delivering measurable improvements in productivity, win rates, and team
          retention:
        </NarrativeParagraph>

        <ResultCardGrid layout="four">
          <ResultCard value={formatPercentage(0.35)} label="Win Rate Increase" variant="primary" />
          <ResultCard
            value={formatPercentage(0.44)}
            label="Ramp Time Reduction"
            variant="secondary"
          />
          <ResultCard
            value={formatCurrency(3200000, { compact: true })}
            label="Additional Revenue"
            variant="primary"
          />
          <ResultCard value={formatPercentage(0.82)} label="Adoption Rate" variant="secondary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Improved overall win rates from 52% to 70%—a 35% improvement',
            'Reduced new hire ramp time from 9 months to 5 months—44% less time to full productivity',
            <>
              Generated {formatCurrency(3200000)} in additional revenue attributed to improved
              skills
            </>,
            <>
              Achieved {formatPercentage(0.82)} adoption rate for learning resources within 90 days
            </>,
            'Reduced sales turnover by 28% through improved manager coaching',
            'Improved manager satisfaction scores from 3.4 to 4.7 out of 5',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Enablement Strategy Insights"
            list="relaxed"
            items={[
              'Peer learning outperforms classroom training—I now design every program with community elements built in',
              'Content adoption correlates directly with sales involvement in creation— reps trust content that other reps helped build',
              'Manager coaching is the multiplier—enabling managers enables the entire team',
            ]}
          />
          <HeadedList
            heading="Technical Insights"
            list="relaxed"
            items={[
              'CRM integration is essential—learning paths should trigger based on deal stage and skill gaps',
              'Analytics drive accountability—usage data helps managers identify disengaged reps before performance suffers',
              'Mobile-first design is non-negotiable—field reps need learning on the go',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that sales enablement is fundamentally about behavior change, not
          content delivery. The best content in the world fails if it doesn't change how reps sell.
          I now measure every enablement initiative by behavior change metrics, not just consumption
          metrics.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
