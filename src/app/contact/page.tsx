import { headers } from 'next/headers'
import { generateMetadata } from '@/app/shared-metadata'
import { ProfessionalServiceJsonLd } from '@/components/seo/json-ld/professional-service-json-ld'
import { BreadcrumbListJsonLd } from '@/components/seo/json-ld/breadcrumb-json-ld'
import ContactPageClient from './contact-client'
import { getFeaturedProjects } from '@/lib/projects'
import { canonicalUrl, SITE_ORIGIN } from '@/lib/absolute-url'
import { SERVICE_METRO } from '@/lib/contact-info'

export const dynamic = 'force-static'
export const metadata = generateMetadata({
  title: 'Contact: Revenue Operations Consulting',
  description: `Get in touch with Richard Hudson for Revenue Operations consulting, sales optimization, and business growth strategies in ${SERVICE_METRO}.`,
  path: '/contact',
  ogPage: 'contact',
})

export default async function ContactPage() {
  const nonce = (await headers()).get('x-nonce')
  const featuredProjects = (await getFeaturedProjects())
    .slice(0, 3)
    .map(({ slug, title, description, results, displayMetrics }) => ({
      slug,
      title,
      description,
      results,
      displayMetrics,
    }))
  return (
    <>
      <ProfessionalServiceJsonLd nonce={nonce} />
      <BreadcrumbListJsonLd
        nonce={nonce}
        items={[
          { name: 'Home', url: SITE_ORIGIN },
          { name: 'Contact', url: canonicalUrl('/contact') },
        ]}
      />
      <ContactPageClient featuredProjects={featuredProjects} />
    </>
  )
}
