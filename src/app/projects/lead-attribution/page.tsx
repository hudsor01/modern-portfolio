import { headers } from 'next/headers'
import { BreadcrumbListJsonLd } from '@/components/seo/json-ld/breadcrumb-json-ld'
import LeadAttributionPageContent from './_components/LeadAttributionPageContent'
import { canonicalUrl, SITE_ORIGIN } from '@/lib/absolute-url'
import { generateMetadata as genMeta } from '@/app/shared-metadata'
import { analyticsDataService } from '@/lib/data-service/service'
import { toLeadAttributionView } from '@/lib/data-service/project-views'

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
  title: 'Marketing Attribution Platform Case Study',
  description:
    'Marketing attribution case study: multi-touch models that raised marketing ROI 34%, saved $480K a year and lifted lead-to-customer conversion 29%.',
  path: '/projects/lead-attribution',
  ogType: 'article',
  ogProject: 'lead-attribution',
})

export default async function LeadAttributionPage() {
  const now = new Date()
  const [attribution, trends] = await Promise.all([
    analyticsDataService.getLeadAttributionData(),
    analyticsDataService.getLeadTrendData(12, true, now),
  ])
  const nonce = (await headers()).get('x-nonce')
  return (
    <>
      <BreadcrumbListJsonLd
        nonce={nonce}
        items={[
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Projects', url: canonicalUrl('/projects') },
          {
            name: 'Marketing Attribution Platform',
            url: canonicalUrl('/projects/lead-attribution'),
          },
        ]}
      />
      <LeadAttributionPageContent {...toLeadAttributionView(attribution, trends)} />
    </>
  )
}
