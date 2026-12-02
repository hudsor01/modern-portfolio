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
import { attributionMetrics } from '../data/constants'
import { formatCurrency } from '../utils'

export function NarrativeSections() {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I was brought in to optimize the marketing analytics stack, I inherited attribution
          models that were fundamentally broken. Traditional linear and time-decay models were
          underestimating channel synergy effects, cross-device journeys were creating attribution
          gaps, and the team was making campaign optimization decisions based on incomplete channel
          interaction data.
        </NarrativeParagraph>
        <NarrativeParagraph>
          With 12 active marketing channels, complex B2B customer journeys, and a $3.2M annual
          marketing budget at stake, the organization needed a sophisticated attribution solution
          that could handle multi-channel complexity. Budget allocation models couldn't account for
          diminishing returns or channel saturation, and there was no way to predict the impact of
          budget shifts across different channel combinations.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was charged with building an advanced multi-channel attribution system that would move
          beyond rule-based models to machine learning-powered insights. My specific mandate
          included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Develop ML-powered attribution that captures complex channel interactions and synergies',
            'Build cross-device customer journey reconstruction using probabilistic modeling',
            'Create budget optimization recommendations with scenario modeling capabilities',
            'Implement channel saturation analysis to identify diminishing returns points',
            'Enable predictive budget planning for quarterly forecasting accuracy above 80%',
            'Reduce attribution analysis time from days to hours with automated insights',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a machine learning-powered multi-channel attribution platform from
          scratch, using advanced algorithms to understand channel interactions and predict optimal
          marketing strategies:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="ML Attribution Engine I Built">
            <BulletList
              variant="compact"
              items={[
                'Algorithmic attribution using ensemble machine learning models',
                'Cross-channel interaction analysis with synergy quantification',
                'Probabilistic customer journey reconstruction across devices',
                'Dynamic attribution weights based on conversion likelihood',
                'Incremental lift testing and media mix optimization',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Predictive Analytics Features">
            <BulletList
              variant="compact"
              items={[
                'Budget optimization recommendations with scenario modeling',
                'Channel saturation curves and diminishing returns analysis',
                'Predictive conversion probability scoring per journey',
                'Real-time campaign performance monitoring with automated alerts',
                'Automated insights generation with actionable recommendations',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally architected the ML pipeline, designed the model interpretability layer for
          marketing team adoption, and led the change management process to shift from
          intuition-based to data-driven budget decisions. The system was deployed in phases to
          validate accuracy before expanding recommendations.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The ML-powered attribution system I built delivered unprecedented insights into channel
          performance and enabled data-driven optimizations that significantly improved marketing
          efficiency:
        </NarrativeParagraph>

        <ResultCardGrid layout="three">
          <ResultCard value="92.4%" label="ML Attribution Accuracy" variant="primary" />
          <ResultCard value="47.8%" label="Conversion Rate Improvement" variant="secondary" />
          <ResultCard
            value={formatCurrency(attributionMetrics.totalROI)}
            label="Marketing ROI Optimization"
            variant="primary"
          />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Discovered channel synergy effects worth $890K annually in previously hidden value',
            'Reduced customer acquisition cost by 31% through optimized channel mix allocation',
            'Increased marketing qualified leads by 38% with same budget through ML-guided reallocation',
            'Improved campaign ROI prediction accuracy from 67% to 92.4% using my ML models',
            'Identified optimal budget allocation across 12 channels, saving $640K annually',
            'Reduced attribution analysis time from 3 days to 2 hours with automated insights',
            'Enabled predictive budget planning with 85% accuracy for quarterly forecasts',
          ]}
        />
      </NarrativeSection>

      {/* Key Learnings */}
      <NarrativeSection title="Key Learnings">
        <NarrativeColumns>
          <HeadedList
            heading="Advanced Attribution Insights"
            list="relaxed"
            items={[
              'Machine learning attribution significantly outperforms rule-based models in complex environments—I now default to ML for any portfolio with 5+ channels',
              'Channel synergy effects can account for 20-30% of total conversion value; this was the most surprising finding of the project',
              'Cross-device attribution requires probabilistic modeling, not deterministic matching—I learned to embrace uncertainty',
              'Budget saturation curves vary dramatically by channel; I now build individual optimization models for each',
            ]}
          />
          <HeadedList
            heading="Implementation Excellence"
            list="relaxed"
            items={[
              'Model interpretability is crucial for marketing team adoption—I invested heavily in explainable AI features',
              "Real-time attribution enables agile campaign optimization that batch analysis can't achieve",
              'Automated insights generation scales attribution analysis across large channel portfolios without added headcount',
              'Predictive capabilities transform attribution from a reporting tool to a strategic planning engine',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project established that advanced attribution modeling is not just about
          measurement—it's about enabling predictive marketing intelligence that can guide strategic
          decisions before campaigns even launch. I now approach every attribution project with
          prediction as the primary goal, not just measurement.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
