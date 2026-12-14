import Link from 'next/link'
import { getDisplayYearMonth } from '@/lib/data-formatters'
import { LINK_HIT_AREA_PHONE, WORDMARK_HIT_AREA_PHONE } from '@/components/ui/control'
import { cn } from '@/lib/utils'

// Sitewide internal-link surface. Every page (including the handful Google has
// actually indexed) renders this footer, so these links create crawl paths +
// distribute what little authority the site has down into the category hubs
// and cornerstone posts — directly targeting the "Discovered – currently not
// indexed" backlog. Curated to GSC-confirmed-live URLs only (no 404 risk).
const FOOTER_SECTIONS: ReadonlyArray<{
  heading: string
  links: ReadonlyArray<{ label: string; href: string; prefetch?: false }>
}> = [
  {
    heading: 'Explore',
    links: [
      { label: 'About', href: '/about' },
      { label: 'Projects', href: '/projects' },
      { label: 'Tools', href: '/tools' },
      { label: 'Resume', href: '/resume', prefetch: false },
      { label: 'Contact', href: '/contact' },
    ],
  },
  {
    heading: 'Revenue Operations',
    links: [
      { label: 'All articles', href: '/blog' },
      { label: 'RevOps insights', href: '/blog/category/revenue-operations' },
      { label: 'Pipeline coverage calculator', href: '/tools/pipeline-coverage-calculator' },
      { label: 'RevOps maturity scorecard', href: '/tools/revops-maturity-scorecard' },
    ],
  },
  {
    heading: 'Popular guides',
    links: [
      {
        label: 'Lead scoring models that work',
        href: '/blog/lead-scoring-models-that-actually-work',
      },
      {
        label: 'Multi-touch attribution',
        href: '/blog/multi-touch-attribution-modeling-best-practices',
      },
      {
        label: 'Revenue intelligence platforms',
        href: '/blog/stop-guessing-how-revenue-intelligence-platforms-reduce-forecast-errors',
      },
      {
        label: 'Customer churn analysis (Python)',
        href: '/blog/advanced-customer-churn-analysis-python',
      },
    ],
  },
]

export function Footer() {
  const currentYear = getDisplayYearMonth().year

  return (
    <footer className="bg-card border-t border-border print:hidden">
      <div className="w-full mx-auto px-4 sm:px-6 lg:px-8 max-w-7xl py-12">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          {/* Brand / intro column */}
          <div className="col-span-2 md:col-span-1 md:row-span-2">
            <Link
              href="/"
              className={cn('font-display text-lg text-foreground', WORDMARK_HIT_AREA_PHONE)}
            >
              Richard Hudson
            </Link>
            <p className="mt-2 max-md:mt-3">
              Revenue Operations — forecasting, pipeline, and GTM analytics for B2B SaaS.
            </p>
          </div>

          {FOOTER_SECTIONS.map((section, i) => (
            <nav
              key={section.heading}
              aria-label={section.heading}
              // Two columns on mobile: an odd last section spans the full row so no grid cell is
              // left empty and its long titles do not wrap. Four columns from md up.
              // Each section is a two-row subgrid (heading row, list row), so sections side by
              // side share one heading-row height: when 'Revenue Operations' wraps at 320 the
              // neighbouring list still starts on the same line (25.1 audit). gap-y-3 is the
              // heading-to-list space the list's mt-3 used to give. Below md the gap is 14px
              // (max-md:gap-y-4), so a link's 13.25px hit-area extension never covers the heading.
              className={cn(
                'row-span-2 grid grid-rows-subgrid items-start gap-y-3',
                'max-md:gap-y-4',
                i === FOOTER_SECTIONS.length - 1 &&
                  FOOTER_SECTIONS.length % 2 === 1 &&
                  'col-span-2 md:col-span-1'
              )}
            >
              <h2 className="font-sans text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {section.heading}
              </h2>
              {/* max-md:space-y-8 = 28px >= 44 - 17.5 = 26.5px between text-sm line boxes, so
                  stacked phone hit boxes never overlap (phones only, owner-approved taller footer). */}
              <ul className="space-y-2 max-md:space-y-8">
                {section.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      prefetch={link.prefetch}
                      className={cn(
                        'text-sm text-muted-foreground hover:text-primary',
                        LINK_HIT_AREA_PHONE
                      )}
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-10 pt-6 border-t border-border flex flex-col md:flex-row justify-between items-center gap-3 text-sm text-muted-foreground max-md:gap-8">
          <div className="flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 max-md:gap-y-4">
            <p>© {currentYear} Richard Hudson. All rights reserved.</p>
            <Link href="/privacy" className={cn('hover:text-primary', LINK_HIT_AREA_PHONE)}>
              Privacy Policy
            </Link>
          </div>
          <a
            href="https://hudsondigitalsolutions.com"
            target="_blank"
            // Intentionally `noopener` only (not `noreferrer`): this is an owned
            // cross-promotion link to the business site, and keeping the Referer
            // header lets Hudson Digital Solutions' analytics attribute the
            // referral traffic from here. `noopener` still closes the
            // window.opener security hole.
            rel="noopener"
            className={cn('hover:text-primary', LINK_HIT_AREA_PHONE)}
          >
            Built by Hudson Digital Solutions
          </a>
        </div>
      </div>
    </footer>
  )
}
