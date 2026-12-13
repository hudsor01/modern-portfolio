import { headers } from 'next/headers'
import { BreadcrumbListJsonLd } from '@/components/seo/json-ld/breadcrumb-json-ld'
import ChurnPageContent from './_components/ChurnPageContent'
import { canonicalUrl, SITE_ORIGIN } from '@/lib/absolute-url'
import { generateMetadata as genMeta } from '@/app/shared-metadata'
import { analyticsDataService } from '@/lib/data-service/service'
import { toChurnView } from '@/lib/data-service/project-views'

export const dynamic = 'force-static'
// ISR (Node runtime): the 12-month window ends at the current America/Chicago
// month as of render time, so the page re-renders hourly instead of freezing at
// build. `expireTime` in next.config.js equals this `revalidate`, so there is no
// stale window. The browser always receives `max-age=0, s-maxage=3600` (no
// stale-while-revalidate). Mirrored by REVENUE_KPI_REVALIDATE_SECONDS in
// e2e/_helpers/quarters.ts and pinned against `expireTime` by growth.test.ts.
export const revalidate = 3600

// Title ≤60 chars with the brand, description ≤160; one project name (the
// catalog's) across title, H1, breadcrumb and JSON-LD. Figures come from the
// write-up and are checked by project-page-copy-sourced.test.ts.
export const metadata = genMeta({
  title: 'Partner Churn Prediction Model Case Study',
  description:
    'Partner churn case study: a prediction model with 89% accuracy that cut quarterly partner churn from 14.2% to 10.9% and lifted high-value retention to 92%.',
  path: '/projects/churn-retention',
  ogType: 'article',
  ogProject: 'churn-retention',
})

export default async function ChurnRetentionPage() {
  const now = new Date()
  const churn = await analyticsDataService.getChurnData(12, true, now)
  const nonce = (await headers()).get('x-nonce')
  return (
    <>
      <BreadcrumbListJsonLd
        nonce={nonce}
        items={[
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Projects', url: canonicalUrl('/projects') },
          {
            name: 'Partner Churn Prediction Model',
            url: canonicalUrl('/projects/churn-retention'),
          },
        ]}
      />
      <ChurnPageContent churnData={toChurnView(churn)} />
    </>
  )
}
