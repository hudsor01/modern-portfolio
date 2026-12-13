import type { Metadata } from 'next'
import { canonicalUrl, SITE_ORIGIN, OG_IMAGE_SIZE, ogImageUrl } from '@/lib/absolute-url'
import { PROJECT_COUNT } from '@/data/projects'
import { REVENUE_IMPACT } from '@/lib/stats'
import { brandTitle } from '@/lib/brand'
import { OG_PAGES, type OgPageKey } from '@/data/og-pages'
import { SERVICE_METRO } from '@/lib/contact-info'

/** The site-wide description; also the last-resort description of a blog post. */
export const SITE_DESCRIPTION = `Revenue Operations Professional in ${SERVICE_METRO}. Salesloft Admin (L1/L2) and HubSpot RevOps certified. ${REVENUE_IMPACT} in partner revenue managed; ${PROJECT_COUNT} case studies.`

export const baseMetadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: 'Richard Hudson | Revenue Operations Professional',
    template: '%s | Richard Hudson',
  },
  description: SITE_DESCRIPTION,
  authors: [{ name: 'Richard Hudson', url: SITE_ORIGIN }],
  creator: 'Richard Hudson',
  publisher: 'Richard Hudson',
  formatDetection: {
    email: true,
    address: true,
    telephone: true,
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'Richard Hudson',
    title: 'Richard Hudson | Revenue Operations Professional',
    description: SITE_DESCRIPTION,
    url: SITE_ORIGIN,
    images: [
      {
        url: ogImageUrl({ page: 'home' }),
        ...OG_IMAGE_SIZE,
        alt: brandTitle(OG_PAGES.home.heading),
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Richard Hudson | Revenue Operations Professional',
    description: SITE_DESCRIPTION,
    images: [ogImageUrl({ page: 'home' })],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  // No site-wide `alternates.canonical` here on purpose. A cascading canonical
  // in root metadata makes any page that omits its own canonical silently point
  // at the homepage — a duplicate-content footgun (it's exactly what made every
  // page on the sister site canonicalize to its homepage). Every route sets its
  // own canonical; a page without one correctly self-canonicalizes via Google.
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || '',
  },
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon-16x16.png',
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      {
        url: '/apple-touch-icon.png',
        sizes: '152x152',
        type: 'image/png',
        rel: 'apple-touch-icon-precomposed',
      },
    ],
  },
  manifest: '/manifest.webmanifest', // Corrected path
}

/**
 * Per-page OG card options. `ogPage`/`ogProject` pick the `/api/og` card by key
 * (never free text) and `ogAlt` overrides its alt text; `ogType` switches the OpenGraph type (project case studies
 * use `'article'`); `keywords` and `additional` merge into the final object.
 */
interface PageMetadataOptions {
  /** Static-page registry key for the share card (`src/data/og-pages.ts`). Defaults to 'home'. */
  ogPage?: OgPageKey
  /** alt text for the OG image. Defaults to the card's heading (or `<title> results preview` for a project). */
  ogAlt?: string
  /** Bypass the root '%s | Richard Hudson' template; use for the home page whose title already leads with the brand. */
  absoluteTitle?: boolean
  /** Catalog project slug; switches the card to the generated results preview. */
  ogProject?: string
  /** OpenGraph type. Defaults to `'website'`; case studies pass `'article'`. */
  ogType?: 'website' | 'article'
  keywords?: string[]
  /** Escape hatch merged last (e.g. robots overrides). */
  additional?: Partial<Metadata>
}

/**
 * The single canonical builder for page-level metadata. Every static page
 * (and the dynamic `[slug]` routes) routes through this so siteName, OG/Twitter
 * cards, canonical URL, and image dimensions have exactly one source of truth.
 *
 * Accepts either the legacy positional form `(title, description, path,
 * additional)` or an options object `({ title, description, path, ... })`.
 */
export function generateMetadata(
  titleOrOptions:
    | string
    | ({ title: string; description: string; path: string } & PageMetadataOptions),
  description?: string,
  path?: string,
  additionalMetadata: Partial<Metadata> = {}
): Metadata {
  const opts =
    typeof titleOrOptions === 'string'
      ? {
          title: titleOrOptions,
          description: description as string,
          path: path as string,
          additional: additionalMetadata,
        }
      : titleOrOptions

  const {
    title,
    ogPage = 'home',
    ogAlt,
    ogProject,
    ogType = 'website',
    keywords,
    additional,
    absoluteTitle,
  } = opts
  // Root canonical is the bare origin (no trailing slash) — `canonicalUrl('/')`
  // would yield '…com/', which Search Console treats as a distinct URL.
  const pageUrl = opts.path === '/' ? SITE_ORIGIN : canonicalUrl(opts.path)
  const cardUrl = ogProject ? ogImageUrl({ project: ogProject }) : ogImageUrl({ page: ogPage })
  // Absolute titles (home) already carry the brand in their own shape.
  const shareTitle = absoluteTitle ? title : brandTitle(title)

  return {
    ...baseMetadata,
    title: absoluteTitle ? { absolute: title } : title,
    description: opts.description,
    ...(keywords ? { keywords } : {}),
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      ...baseMetadata.openGraph,
      type: ogType,
      title: shareTitle,
      description: opts.description,
      url: pageUrl,
      images: [
        {
          url: cardUrl,
          ...OG_IMAGE_SIZE,
          alt:
            ogAlt ??
            (ogProject ? `${title} results preview` : brandTitle(OG_PAGES[ogPage].heading)),
        },
      ],
    },
    twitter: {
      ...baseMetadata.twitter,
      title: shareTitle,
      description: opts.description,
      images: [cardUrl],
    },
    ...(additional ?? {}),
  }
}
