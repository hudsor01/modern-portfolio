import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stripComments } from '@/lib/__tests__/source-scan'
import { REVENUE_IMPACT, REVENUE_IMPACT_LABEL } from '@/lib/stats'
import { projectTitle, showcaseProjects } from '../projects'

const entry = showcaseProjects.find((p) => p.slug === 'revenue-kpi')

describe('revenue-kpi figures reconcile with the case-study write-up', () => {
  it('card displayMetrics match the narrative', () => {
    expect(entry?.displayMetrics.map((m) => m.value)).toEqual([REVENUE_IMPACT, '67%', '94%'])
    expect(entry?.displayMetrics.map((m) => m.label)).toEqual([
      REVENUE_IMPACT_LABEL,
      'Manual Reporting Cut',
      'Forecast Accuracy',
    ])
  })

  it('contains no stale figures', () => {
    const json = JSON.stringify({
      ...entry,
      displayMetrics: entry?.displayMetrics.map((m) => ({ label: m.label, value: m.value })),
    })
    for (const stale of [
      '$3.7M',
      '$4.8M',
      '95%',
      '40%',
      '65%',
      '15+ hours',
      '10+ hours',
      'Revenue Increase',
      'additional revenue',
      'Revenue Operations Dashboard',
      '10 hours saved weekly',
    ])
      expect(json).not.toContain(stale)
  })

  it('results rows carry write-up figures', () => {
    const rows = entry?.results ?? []
    expect(rows.find((r) => r.metric === 'Forecast Accuracy')).toMatchObject({
      before: '82%',
      after: '94%',
      improvement: '15%',
    })
    expect(rows.find((r) => r.metric === 'Manual Reporting Time')).toMatchObject({
      before: '15 hours/week',
      after: '5 hours/week',
      improvement: '67%',
    })
  })

  it('narrative source contains the same figures', () => {
    const src = readFileSync(
      join(process.cwd(), 'src/app/projects/revenue-kpi/_components/NarrativeSections.tsx'),
      'utf8'
    )
    for (const s of [
      'formatCurrency(4200000)',
      'label="Partner Revenue Managed"',
      'Reporting time fell from 15 to 5 hours a week',
      'value="94%"',
      'value="67%"',
      '432%',
      '82%',
    ]) {
      expect(src).toContain(s)
    }
  })

  it('is titled once, from the catalog', () => {
    expect(projectTitle('revenue-kpi')).toBe('Revenue KPI Dashboard')
    expect(() => projectTitle('nope')).toThrow('Unknown project: nope')
  })

  it('page and H1 read the catalog title', () => {
    const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')
    const page = read('src/app/projects/revenue-kpi/page.tsx')
    const client = read('src/app/projects/revenue-kpi/_components/RevenueKPIClient.tsx')
    expect(page).toContain("projectTitle('revenue-kpi')")
    expect(client).toContain("projectTitle('revenue-kpi')")
    const literal = /(['"])Revenue KPI Dashboard\1/g
    expect(stripComments(client).match(literal) ?? []).toEqual([])
    // 41-06 migrates the JSON-LD ogImageUrl call and tightens this to zero.
    const remaining = stripComments(page).match(literal) ?? []
    expect(remaining).toEqual([])
    // og-wiring.test.ts reads a single-quoted genMeta title and compares it with the
    // ogImageUrl title until 41-06 rewrites it, so those two literals stay; pin them
    // to the catalog title so they cannot drift from it.
    const caseStudy = `'${projectTitle('revenue-kpi')} Case Study'`
    expect(stripComments(page).split(caseStudy)).toHaveLength(3)
  })
})
