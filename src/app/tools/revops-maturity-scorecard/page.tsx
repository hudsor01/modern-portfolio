import Link from 'next/link'
import { cn } from '@/lib/utils'
import { LINK_HIT_AREA } from '@/components/ui/control'
import { type FaqItem, FAQPageJsonLd } from '@/components/seo/json-ld/faq-json-ld'
import { BreadcrumbListJsonLd } from '@/components/seo/json-ld/breadcrumb-json-ld'
import { getTool, toolTrail, trailJsonLdItems } from '@/data/tools'
import { ToolPageHeader, ToolPageShell } from '@/components/tools/tool-page-shell'
import { ToolFaq } from '@/components/tools/tool-faq'
import { ToolRelatedReading } from '@/components/tools/tool-related-reading'
import { generateMetadata as genMeta } from '@/app/shared-metadata'
import { RevOpsMaturityScorecard } from './_components/revops-maturity-scorecard'

const TOOL = getTool('revops-maturity-scorecard')
const TRAIL = toolTrail(TOOL)
const PATH = TOOL.href
// ≤60 chars with the brand and ≤160 for the description, so search results
// show them whole.
const TITLE = 'RevOps Maturity Scorecard: Free Assessment'
const DESCRIPTION =
  'Free RevOps maturity assessment: score process, data, technology and alignment in two minutes and get your maturity level and next move. No email required.'

const FAQS: FaqItem[] = [
  {
    question: 'What is RevOps maturity?',
    answer:
      'RevOps maturity is how systematic and repeatable your revenue engine is across four pillars: process (documented, followed motions), data (clean and trusted), technology (an integrated, right-sized stack), and alignment (Sales, Marketing, and CS on one number). Higher maturity means more predictable revenue and less reliance on heroics.',
  },
  {
    question: 'What are the levels of revenue operations maturity?',
    answer:
      'This scorecard uses five levels: 1 Ad-hoc (heroics and spreadsheets), 2 Emerging (inconsistent process), 3 Defined (documented and mostly followed), 4 Managed (process, data, and tools reinforce each other), and 5 Optimized (a strategic, automated, aligned engine).',
  },
  {
    question: 'How do I assess my RevOps maturity?',
    answer:
      'Rate your team honestly on 16 statements across the four pillars. The scorecard averages each pillar, rolls them into an overall level once every pillar has at least one answer, points out the pillar holding the others back when one is, and suggests a next move that fits your scores. It takes about two minutes and requires no email.',
  },
  {
    question: 'What is the most common RevOps maturity mistake?',
    answer:
      'Buying technology that is more mature than your data and process can support — automating a broken process just produces broken outputs faster, and AI or attribution tools inherit whatever quality your CRM data already has. The scorecard flags this “tools you can’t feed” gap when your technology score is at least a full level ahead of the weaker of your data and process scores and that weaker score is still below the Managed level.',
  },
  {
    question: 'How should I read my maturity level?',
    answer:
      'Read it against the level descriptions, not against other companies. Each of the five levels describes what revenue operations look like at that stage, and your level comes from the average of your four pillar scores. The scorecard does not compare you with other teams, so the level descriptions are the benchmark.',
  },
  {
    question: 'Why is the scorecard free with no email gate?',
    answer:
      'A maturity score is only useful if you can act on it immediately. Gating the result behind a form adds friction and tempts inflated benchmarks. This one runs entirely in your browser, shows your result as you answer, and never asks for an email.',
  },
]

export const metadata = genMeta({
  title: TITLE,
  description: DESCRIPTION,
  path: PATH,
  ogTitle: 'RevOps Maturity Scorecard',
  subtitle: 'Score your revenue operations in 2 minutes',
  ogAlt: 'RevOps Maturity Scorecard',
})

// The root layout reads request headers (CSP nonce), which makes every route
// dynamic unless it opts out; nothing here varies per request.
export const dynamic = 'force-static'

export default function RevOpsMaturityScorecardPage() {
  return (
    <>
      <BreadcrumbListJsonLd items={trailJsonLdItems(TRAIL)} />
      <FAQPageJsonLd faqs={FAQS} />

      <ToolPageShell>
        <ToolPageHeader
          trail={TRAIL}
          className="mb-10 max-w-3xl"
          heading={<h1 className="mb-4">RevOps Maturity Scorecard</h1>}
          intro={
            <p>
              Where does your revenue engine actually stand? Rate your team across the four pillars
              that drive RevOps maturity — <strong>process, data, technology, and alignment</strong>{' '}
              — and get your maturity level, a score for each pillar, and a next move that fits
              where you stand. Two minutes, no email.
            </p>
          }
        />

        {/* First use sends one 'Tool Used' event via the layout listener; no
            answers are sent and the tool itself imports no analytics. */}
        <div data-track-input="Tool Used" data-track-location="revops-maturity-scorecard">
          <RevOpsMaturityScorecard />
        </div>

        <section className="mt-16 max-w-3xl">
          <h2 className="mb-4">Why your weakest pillar is your ceiling</h2>
          <div className="space-y-4 text-muted-foreground leading-relaxed">
            <p className="text-base">
              RevOps maturity isn’t an average you can buy your way out of — it’s gated by your
              weakest pillar. A best-in-class tech stack sitting on dirty CRM data produces
              confident, automated, wrong answers. That’s why, when one pillar trails the others,
              the scorecard points you at it instead of the one that’s most fun to improve.
            </p>
            <p className="text-base">
              The most expensive mistake is buying <strong>technology</strong>
              {' more mature than your '}
              <strong>data</strong> and <strong>process</strong> can support. Automating a broken
              process just makes broken outputs faster; AI and attribution tools inherit whatever
              quality your data already has. The scorecard flags this “tools you can’t feed” gap
              when it sees it.
            </p>
            <p className="text-base">
              The honest order of operations is almost always the same: document the process, clean
              the data, then let technology automate what’s now repeatable — with alignment making
              sure every team is optimizing the same revenue number.
            </p>
          </div>
        </section>

        <ToolFaq faqs={FAQS} />

        <ToolRelatedReading heading="Related reading & tools">
          <li>
            <Link
              data-track="Tool Click"
              data-track-location="tool-related"
              href="/tools/pipeline-coverage-calculator"
              className={cn('hover:underline', LINK_HIT_AREA)}
            >
              Pipeline Coverage Calculator — how much pipeline you really need
            </Link>
          </li>
          <li>
            <Link
              data-track="Post Click"
              data-track-location="tool-related"
              href="/blog/complete-guide-revenue-operations-strategy"
              className={cn('hover:underline', LINK_HIT_AREA)}
            >
              The complete guide to revenue operations strategy
            </Link>
          </li>
          <li>
            <Link
              data-track="Post Click"
              data-track-location="tool-related"
              href="/blog/stop-guessing-how-to-cut-sales-forecast-variance"
              className={cn('hover:underline', LINK_HIT_AREA)}
            >
              How to cut sales forecast variance
            </Link>
          </li>
          <li>
            <Link
              data-track="Project Click"
              data-track-location="tool-related"
              href="/projects/revenue-operations-center"
              className={cn('hover:underline', LINK_HIT_AREA)}
            >
              Case study: Revenue Operations Center
            </Link>
          </li>
        </ToolRelatedReading>
      </ToolPageShell>
    </>
  )
}
