import { BreadcrumbListJsonLd } from '@/components/seo/json-ld/breadcrumb-json-ld'
import { ToolCard } from '@/components/tools/tool-card'
import { ToolPageHeader, ToolPageShell } from '@/components/tools/tool-page-shell'
import { generateMetadata as genMeta } from '@/app/shared-metadata'
import { TOOLS_HUB_PATH, tools, toolTrail, trailJsonLdItems } from '@/data/tools'

const TRAIL = toolTrail()

// The root layout reads request headers (CSP nonce), which makes every route
// dynamic unless it opts out. Nothing here varies per request, so serve the
// prerendered HTML like the other static pages.
export const dynamic = 'force-static'

export const metadata = genMeta({
  title: 'RevOps Tools: Pipeline Coverage & Maturity',
  description:
    'Two free RevOps tools: a pipeline coverage calculator driven by win rate and a RevOps maturity scorecard. Both run in your browser with no email required.',
  path: TOOLS_HUB_PATH,
  ogTitle: 'RevOps Tools',
  subtitle: 'Pipeline coverage calculator and maturity scorecard',
  ogAlt: 'RevOps Tools',
})

export default function ToolsPage() {
  return (
    <>
      <BreadcrumbListJsonLd items={trailJsonLdItems(TRAIL)} />

      <ToolPageShell>
        <ToolPageHeader
          trail={TRAIL}
          className="mb-10 max-w-3xl"
          heading={<h1 className="mb-4">Free RevOps Tools</h1>}
          intro={
            <p>
              Two free revenue operations tools. Each runs in your browser and asks for no email.
            </p>
          }
        />

        <ul className="grid gap-6 md:grid-cols-2">
          {tools.map((tool) => (
            <li key={tool.slug}>
              <ToolCard tool={tool} />
            </li>
          ))}
        </ul>
      </ToolPageShell>
    </>
  )
}
