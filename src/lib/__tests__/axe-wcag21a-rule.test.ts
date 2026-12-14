import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

/**
 * The axe spec's `wcag21a` tag maps to a single rule in axe 4.14.1,
 * label-content-name-mismatch (WCAG 2.5.3 Label in Name). An upgrade that
 * retags it or marks it experimental would turn the tag into a silent no-op
 * (D-11). axe-core is loaded the way the e2e gate gets it, through
 * @axe-core/playwright's own resolution, so the copy checked is the copy injected.
 */

const RULE = 'label-content-name-mismatch'

type RuleInfo = { ruleId: string; tags: string[] }
type Axe = {
  version: string
  getRules: (tags?: string[]) => RuleInfo[]
  run: (
    context: Document,
    options: { runOnly: { type: 'tag'; values: string[] } }
  ) => Promise<{
    violations: { id: string }[]
    incomplete: { id: string }[]
    passes: { id: string }[]
  }>
}

const requireFromPlaywright = createRequire(
  createRequire(import.meta.url).resolve('@axe-core/playwright')
)
const axe = requireFromPlaywright('axe-core') as Axe

function wcag21aProblems(rules: RuleInfo[]): string[] {
  const rule = rules.find((r) => r.ruleId === RULE)
  const problems: string[] = []
  if (!rule?.tags.includes('wcag21a')) problems.push(`${RULE} is not in wcag21a`)
  if (rule?.tags.includes('experimental')) problems.push(`${RULE} is experimental`)
  return problems
}

describe('axe wcag21a tag (D-11)', () => {
  it('loads a real axe 4.x', () => {
    expect(axe.version).toMatch(/^4\.\d+\.\d+$/)
  })

  it('the real rule list has no problems', () => {
    expect(wcag21aProblems(axe.getRules())).toEqual([])
    expect(axe.getRules(['wcag21a']).map((r) => r.ruleId)).toContain(RULE)
  })

  it('reports each seeded negative once', () => {
    expect(wcag21aProblems([])).toEqual([`${RULE} is not in wcag21a`])
    expect(wcag21aProblems([{ ruleId: RULE, tags: ['wcag253'] }])).toEqual([
      `${RULE} is not in wcag21a`,
    ])
    expect(wcag21aProblems([{ ruleId: RULE, tags: ['wcag21a', 'experimental'] }])).toEqual([
      `${RULE} is experimental`,
    ])
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('the rule runs under runOnly wcag21a', async () => {
    document.body.innerHTML = '<a href="#x" aria-label="Go">Read more</a>'
    const results = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag21a'] } })
    // jsdom has no layout, so the rule may land in incomplete; any bucket proves it ran.
    const ran = [...results.violations, ...results.incomplete, ...results.passes].map((r) => r.id)
    expect(ran).toContain(RULE)
  })
})
