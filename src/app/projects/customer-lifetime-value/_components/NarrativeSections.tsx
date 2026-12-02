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
import { formatCurrency } from '../utils'

export function NarrativeSections() {
  return (
    <NarrativeStack>
      {/* Situation */}
      <NarrativeSection title="Situation">
        <NarrativeParagraph>
          When I took over the customer analytics function, I discovered the organization had zero
          visibility into which customers would be valuable long-term versus which would churn.
          Marketing was treating all customers equally, sales couldn't prioritize leads, and
          customer success was spreading resources thin across 4,287 active accounts without any
          risk-based framework.
        </NarrativeParagraph>
        <NarrativeParagraph>
          The lack of predictive analytics was costing us real money—we were acquiring low-value
          customers at the same cost as high-value ones, and our retention efforts were entirely
          reactive. I knew we needed a scientific approach to understanding customer value that
          could transform how every team makes decisions.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Task */}
      <NarrativeSection title="Task">
        <NarrativeParagraph>
          I was tasked with building a customer lifetime value prediction model that would become
          the foundation for data-driven decision-making across the entire organization. My specific
          objectives included:
        </NarrativeParagraph>
        <BulletList
          variant="indented"
          items={[
            'Develop predictive CLV models with at least 90% accuracy for customer segmentation',
            'Create a multi-tier customer segmentation framework based on predicted lifetime value',
            'Build early warning systems to identify at-risk customers before they churn',
            'Enable marketing to allocate budget based on predicted customer value, not historical averages',
            'Integrate predictions with CRM and marketing automation for actionable insights',
            'Deliver 24-month revenue forecasting with confidence intervals',
          ]}
        />
      </NarrativeSection>

      {/* Action */}
      <NarrativeSection title="Action">
        <NarrativeParagraph>
          I designed and built a comprehensive CLV prediction system from scratch, combining machine
          learning algorithms with RFM analysis to segment customers and predict future value with
          unprecedented accuracy:
        </NarrativeParagraph>

        <NarrativeColumns spaced>
          <FeatureCard title="Analytical Framework I Built">
            <BulletList
              variant="compact"
              items={[
                'RFM analysis (Recency, Frequency, Monetary) segmentation engine',
                'Predictive modeling using customer behavior patterns and ML algorithms',
                'Cohort analysis and retention curve modeling for trend identification',
                'Churn probability scoring with automated early warning triggers',
                'Dynamic customer journey mapping with intervention recommendations',
              ]}
            />
          </FeatureCard>
          <FeatureCard title="Technical Implementation">
            <BulletList
              variant="compact"
              items={[
                'Interactive dashboard with segment drill-down capabilities',
                'Real-time customer scoring integrated with CRM workflows',
                'Automated segment assignment with personalized recommendations',
                'Integration with marketing automation for targeted campaigns',
                '24-month forecasting engine with confidence intervals',
              ]}
            />
          </FeatureCard>
        </NarrativeColumns>

        <NarrativeParagraph spaced>
          I personally led the data science effort, designed the 5-tier segmentation methodology,
          and trained cross-functional teams on leveraging CLV insights for their specific use
          cases. The rollout was phased by team to ensure adoption before expanding capabilities.
        </NarrativeParagraph>
      </NarrativeSection>

      {/* Result */}
      <NarrativeSection title="Result" stack="loose">
        <NarrativeParagraph>
          The CLV prediction model I built transformed how the organization approaches customer
          relationships, enabling data-driven decisions that delivered measurable revenue impact:
        </NarrativeParagraph>

        <ResultCardGrid layout="three">
          <ResultCard
            value={formatCurrency(1276000)}
            label="Predicted Revenue Impact"
            variant="primary"
          />
          <ResultCard value="94.3%" label="Prediction Accuracy Achieved" variant="secondary" />
          <ResultCard value="42%" label="Improvement in Marketing ROI" variant="primary" />
        </ResultCardGrid>

        <HeadedList
          heading="Quantified Business Outcomes I Delivered:"
          list="indented"
          items={[
            'Increased customer retention rate by 18% through proactive intervention triggers',
            'Reduced churn probability from 21% to 12.8% for at-risk segments',
            'Improved marketing campaign efficiency by 42% through value-based targeting',
            'Enabled 5-tier customer segmentation with 96.7% model confidence',
            'Identified 1,156 high-value customers contributing 67% of revenue—enabling focused investment',
            'Reduced customer acquisition cost by 28% through channel optimization based on CLV predictions',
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
              'Customer behavior patterns are far more predictable than I initially assumed when proper data science techniques are applied consistently',
              'The top 20% of customers (Champions + Loyal) contribute 60%+ of total revenue— validating focused investment strategies',
              'Predictive models need regular retraining; I now schedule quarterly recalibration as market conditions evolve',
              'Early intervention is 3x more cost-effective than reactive retention—I learned to prioritize prevention over cure',
            ]}
          />
          <HeadedList
            heading="Technical Insights"
            list="relaxed"
            items={[
              'RFM analysis combined with behavioral data significantly outperforms demographic-only segmentation—I now start every CLV project with RFM foundations',
              '24-month prediction horizon provides optimal balance between accuracy and actionability for most business planning cycles',
              "Real-time scoring enables dynamic customer journey optimization that static segments can't achieve",
              'Visual dashboards drive adoption when they answer specific business questions, not just display data',
            ]}
          />
        </NarrativeColumns>
        <NarrativeParagraph spaced>
          This project taught me that sophisticated analytics can be made accessible and actionable
          for business teams. The key is translating complex predictions into simple, clear
          recommendations that drive immediate action—I now apply this principle to every analytics
          system I build.
        </NarrativeParagraph>
      </NarrativeSection>
    </NarrativeStack>
  )
}
