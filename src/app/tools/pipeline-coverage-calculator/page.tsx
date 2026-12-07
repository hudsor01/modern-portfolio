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
import { PipelineCoverageCalculator } from './_components/pipeline-coverage-calculator'

const TOOL = getTool('pipeline-coverage-calculator')
const TRAIL = toolTrail(TOOL)
const PATH = TOOL.href
// ≤60 chars with the brand and ≤160 for the description, so search results show
// them whole; the 3× contrast stays in the description and the OG subtitle.
const TITLE = 'Pipeline Coverage Calculator by Win Rate'
const DESCRIPTION =
  'Free pipeline coverage calculator: enter your win rate and revenue target to get the coverage ratio and qualified pipeline you need, not the generic 3× rule.'

const FAQS: FaqItem[] = [
  {
    question: 'What is pipeline coverage?',
    answer:
      'Pipeline coverage is the ratio of open pipeline value to your revenue target for the period. A 4× coverage means you have four dollars of open pipeline for every dollar of quota. It tells you whether you have enough pipeline to realistically hit the number.',
  },
  {
    question: 'What is a good pipeline coverage ratio?',
    answer:
      'It depends entirely on your win rate: required coverage ≈ 1 ÷ win rate. A team that wins 25% of qualified opportunities needs about 4× coverage; at a 40% win rate you need ~2.5×; at 15% you need ~6.7×. The flat “3× rule” only happens to fit a ~33% win rate.',
  },
  {
    question: 'How do I calculate the pipeline I need to hit quota?',
    answer:
      'Required pipeline = revenue target ÷ win rate, optionally multiplied by a safety margin for slippage and timing. For a $1M target at a 25% win rate, you need $1,000,000 ÷ 0.25 = $4,000,000 of qualified pipeline.',
  },
  {
    question: 'Why is the 3× pipeline rule misleading?',
    answer:
      'Because it ignores win rate. Teams with a low win rate badly under-build pipeline if they trust 3×, and high-win-rate teams waste reps’ time over-building. Coverage should be derived from your actual win rate, not a one-size-fits-all constant.',
  },
  {
    question: 'Should I count all of my open pipeline?',
    answer:
      'No. Strip out stalled and zombie deals first — opportunities with no recent activity, no compelling event, or a long-past close date. Coverage should be measured against genuinely qualified pipeline, which is why this calculator includes a “% truly qualified” haircut.',
  },
]

export const metadata = genMeta({
  title: TITLE,
  description: DESCRIPTION,
  path: PATH,
  ogTitle: 'Pipeline Coverage Calculator',
  subtitle: 'Win-rate-driven, not the 3× rule',
  ogAlt: 'Pipeline Coverage Calculator',
})

// The root layout reads request headers (CSP nonce), which makes every route
// dynamic unless it opts out; nothing here varies per request.
export const dynamic = 'force-static'

export default function PipelineCoverageCalculatorPage() {
  return (
    <>
      <BreadcrumbListJsonLd items={trailJsonLdItems(TRAIL)} />
      <FAQPageJsonLd faqs={FAQS} />

      <ToolPageShell>
        <ToolPageHeader
          trail={TRAIL}
          className="mb-10"
          heading={<h1 className="mb-4">Pipeline Coverage Calculator</h1>}
          intro={
            <p className="max-w-3xl">
              How much pipeline do you actually need to hit your number? Not 3× — that’s a guess.
              The honest answer is driven by your <strong>win rate</strong>. Enter yours below to
              get the coverage ratio and qualified pipeline you really need.
            </p>
          }
        />

        {/* First use sends one 'Tool Used' event via the layout listener; no
            values are sent and the tool itself imports no analytics. */}
        <div data-track-input="Tool Used" data-track-location="pipeline-coverage-calculator">
          <PipelineCoverageCalculator />
        </div>

        <section className="mt-16 max-w-3xl">
          <h2 className="mb-4">Why the “3× pipeline” rule is wrong for most teams</h2>
          <div className="space-y-4 text-muted-foreground leading-relaxed">
            <p className="text-base">
              The 3× rule is everywhere because it’s easy to remember — but it’s only correct for a
              team winning roughly one in three qualified opportunities. The real relationship is
              simple: <strong>required coverage ≈ 1 ÷ win rate.</strong>
            </p>
            <p className="text-base">
              If you win <strong>15%</strong> of opps, 3× coverage leaves you ~55% short of the
              pipeline you need — you’ll miss quota while believing you’re covered. If you win{' '}
              <strong>40%</strong>, 3× has your reps chasing 17% more pipeline than necessary,
              burning capacity that should go into working live deals.
            </p>
            <p className="text-base">
              Coverage also only counts pipeline that can actually close. Stalled deals, no
              compelling event, close dates three quarters in the past — strip them out with the “%
              truly qualified” control, because covered-on-paper isn’t covered.
            </p>
          </div>
        </section>

        <ToolFaq faqs={FAQS} />

        <ToolRelatedReading heading="Related reading">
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
              data-track="Post Click"
              data-track-location="tool-related"
              href="/blog/lead-scoring-models-that-actually-work"
              className={cn('hover:underline', LINK_HIT_AREA)}
            >
              Lead scoring models that actually work
            </Link>
          </li>
          <li>
            <Link
              data-track="Project Click"
              data-track-location="tool-related"
              href="/projects/forecast-pipeline-intelligence"
              className={cn('hover:underline', LINK_HIT_AREA)}
            >
              Case study: Forecast &amp; Pipeline Intelligence
            </Link>
          </li>
          <li>
            <Link
              data-track="Project Click"
              data-track-location="tool-related"
              href="/projects/deal-funnel"
              className={cn('hover:underline', LINK_HIT_AREA)}
            >
              Case study: Sales Funnel Optimization
            </Link>
          </li>
        </ToolRelatedReading>
      </ToolPageShell>
    </>
  )
}
