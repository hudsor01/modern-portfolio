/**
 * Static-page registry for the `/api/og` share card. Client-safe: it imports only
 * dependency-free constants. This is the only text a non-project card draws; pages
 * reference a key through `generateMetadata({ ogPage })` and the route resolves any
 * query value through `resolveOgPage`.
 */
import { CONTACT } from '@/lib/contact-info'
import { REVENUE_IMPACT, REVENUE_IMPACT_LABEL } from '@/lib/stats'

interface OgPageEntry {
  heading: string
  subtitle: string
}

export const OG_PAGES = {
  home: {
    heading: 'Revenue Operations Professional',
    subtitle: `${REVENUE_IMPACT} ${REVENUE_IMPACT_LABEL}`,
  },
  about: { heading: 'About Richard Hudson', subtitle: 'Revenue Operations Professional' },
  blog: { heading: 'Blog', subtitle: 'Revenue Operations Insights' },
  tools: {
    heading: 'RevOps Tools',
    subtitle: 'Pipeline coverage calculator and maturity scorecard',
  },
  'pipeline-coverage-calculator': {
    heading: 'Pipeline Coverage Calculator',
    subtitle: 'Win-rate-driven, not the 3× rule',
  },
  'revops-maturity-scorecard': {
    heading: 'RevOps Maturity Scorecard',
    subtitle: 'Score your revenue operations in 2 minutes',
  },
  projects: {
    heading: 'Revenue Operations Projects',
    subtitle: 'Case studies with measured results',
  },
  resume: { heading: 'Richard Hudson', subtitle: 'Revenue Operations Résumé' },
  contact: {
    heading: 'Contact Richard Hudson',
    subtitle: `${CONTACT.location.display} · Revenue Operations`,
  },
  privacy: {
    heading: 'Privacy Policy',
    subtitle: 'Contact messages, cookie-free visit statistics and error reports',
  },
} as const satisfies Record<string, OgPageEntry>

export type OgPageKey = keyof typeof OG_PAGES

const OG_PAGE_KEY_RE = /^[a-z0-9-]{1,60}$/

/** Own-property gate: anything but a registered key (prototype names included) is home. */
export function resolveOgPage(key: string | null | undefined): (typeof OG_PAGES)[OgPageKey] {
  if (typeof key === 'string' && OG_PAGE_KEY_RE.test(key) && Object.hasOwn(OG_PAGES, key)) {
    return OG_PAGES[key as OgPageKey]
  }
  return OG_PAGES.home
}
