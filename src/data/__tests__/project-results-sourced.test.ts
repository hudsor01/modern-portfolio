// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { showcaseProjects } from '../projects'
import {
  classifyRow,
  corpusNumbers,
  extractFigures,
  hasChangeStem,
  isSourced,
  NARRATIVE_CONSTANTS,
  narrativeCorpus,
  plainNumbers,
  projectSlugDirs,
  rowFigureErrors,
  unsourced,
  words,
  CONTEXT_EXCEPTIONS,
} from './sourcing'

const PLACEHOLDER_RE = /^(Baseline|N\/A|Uneven|Manual|None|Basic)$/i

function checkRow(
  slug: string,
  row: { metric: string; before: string; after: string; improvement: string }
) {
  return rowFigureErrors(slug, row)
}

function checkText(slug: string, text: string, label: string[] = []) {
  return unsourced(slug, 'text', text, label)
}

describe('sourcing detector', () => {
  it('a fabricated row fails against forecast-pipeline-intelligence', () => {
    const r = checkRow('forecast-pipeline-intelligence', {
      metric: 'Early Warning Detection',
      before: '52%',
      after: '89%',
      improvement: '71%',
    })
    expect(r.errors.length).toBeGreaterThan(0)
    expect(r.errors.join('\n')).toContain('52%')
  })

  it('63% passes there (positive control)', () => {
    expect(checkText('forecast-pipeline-intelligence', '63%').errors).toEqual([])
  })

  it('a bare integer needs a context word near it in the write-up', () => {
    const ok = extractFigures('47', ['Territories'])[0]
    const bad = extractFigures('47', ['Widgets'])[0]
    expect(ok && isSourced(ok, 'quota-territory-management')).toBe(true)
    expect(bad && isSourced(bad, 'quota-territory-management')).toBe(false)
  })

  it('83.2% is sourced only through the formatter rule', () => {
    const corpus = narrativeCorpus('partner-performance')
    expect(plainNumbers(corpus).has(83.2)).toBe(false)
    expect(corpusNumbers(corpus).has(83.2)).toBe(true)
    expect(checkText('partner-performance', '83.2%', ['Win', 'Rate']).errors).toEqual([])
  })

  it('a "by 26%" change claim fails where 26% is only a baseline', () => {
    const slug = 'forecast-pipeline-intelligence'
    expect(checkText(slug, 'Reduced deal slippage by 26%').errors.length).toBeGreaterThan(0)
    expect(checkText(slug, 'Reduced deal slippage from 26% to 19%').errors).toEqual([])
  })

  it('the left side of an "X → Y" card is a baseline, not a change', () => {
    // forecast's write-up card reads "26% → 19%" (Deal Slippage); 26% there is
    // the starting value, so it cannot source "reduced by 26%".
    const corpus = narrativeCorpus('forecast-pipeline-intelligence')
    expect(corpus).toContain('26% → 19%')
    expect(
      checkText('forecast-pipeline-intelligence', 'Slippage reduced by 26%').errors.length
    ).toBeGreaterThan(0)
  })

  it('a genuine change claim passes', () => {
    expect(checkText('sales-enablement', 'a 35% improvement').errors).toEqual([])
  })

  it('page copy is outside the corpus', () => {
    expect(narrativeCorpus('forecast-pipeline-intelligence')).not.toContain(
      'reduced slippage by 26%'
    )
  })

  it('change-stem and word helpers behave', () => {
    expect(hasChangeStem('executive summary')).toBe(false)
    expect(hasChangeStem('cut costs')).toBe(true)
    expect(words('the with from ramp')).toEqual(['ramp'])
  })
})

describe('sourcing non-vacuity', () => {
  it('discovers exactly the showcase slugs', () => {
    expect(projectSlugDirs()).toEqual(showcaseProjects.map((p) => p.slug).sort())
  })
  it('NARRATIVE_CONSTANTS holds exactly the churn entry, found verbatim', () => {
    expect(NARRATIVE_CONSTANTS).toEqual([
      {
        slug: 'churn-retention',
        file: '_components/ChurnPageContent.tsx',
        snippet: 'revenueSaved={830000}',
      },
    ])
    for (const c of NARRATIVE_CONSTANTS) {
      const src = readFileSync(join(process.cwd(), 'src/app/projects', c.slug, c.file), 'utf8')
      expect(src).toContain(c.snippet)
    }
    for (const x of CONTEXT_EXCEPTIONS) {
      const corpus = narrativeCorpus(x.slug)
      expect(corpus, `exception snippet for ${x.slug} ${x.figure}`).toContain(x.snippet)
      expect(x.snippet).toContain(x.figure)
    }
    expect(CONTEXT_EXCEPTIONS).toHaveLength(1)
  })
  it('every project contributes at least one checked figure', () => {
    for (const p of showcaseProjects) {
      let n = extractFigures(p.client).length
      for (const m of p.displayMetrics) n += extractFigures(m.value).length
      for (const r of p.results)
        n += extractFigures(r.before).length + extractFigures(r.after).length
      expect(n, p.slug).toBeGreaterThanOrEqual(1)
    }
  })
})

for (const p of showcaseProjects) {
  describe(`results sourced: ${p.slug}`, () => {
    it('corpus is non-empty', () => {
      expect(narrativeCorpus(p.slug).length).toBeGreaterThan(500)
    })

    it('client descriptor numbers are sourced', () => {
      expect(unsourced(p.slug, 'client', p.client).errors).toEqual([])
    })

    it('results rows are sourced', () => {
      const errors = p.results.flatMap((r) => checkRow(p.slug, r).errors)
      expect(errors.join('\n')).toBe('')
    })

    it('every row is paired or improvement-only', () => {
      const bad = p.results
        .filter(
          (r) => !classifyRow(r) || PLACEHOLDER_RE.test(r.before) || PLACEHOLDER_RE.test(r.after)
        )
        .map((r) => `${r.metric}: ${r.before} -> ${r.after} (${r.improvement})`)
      expect(bad.join('\n')).toBe('')
    })

    it('displayMetrics are sourced', () => {
      const errors = p.displayMetrics.flatMap(
        (m) =>
          unsourced(p.slug, `displayMetric ${m.label}`, m.value, words(m.label), {
            labelChange: hasChangeStem(m.label),
          }).errors
      )
      expect(errors.join('\n')).toBe('')
    })

    it('description, longDescription and impact are sourced', () => {
      const errors = [p.description, p.longDescription, ...p.impact].flatMap(
        (t) => unsourced(p.slug, t.slice(0, 40), t).errors
      )
      expect(errors.join('\n')).toBe('')
    })
  })
}

/**
 * A row's `improvement` must be the arithmetic of its own before/after: the
 * rounded relative change, or the point difference when it says "pts". Sales
 * enablement once claimed 34% for 52% -> 70% (34.6%) and 45% for 9 -> 5 months
 * (44.4%); the write-up sourced the wrong figure, so only this check catches it.
 */
/** An exact amount ("52%", "$247", "14.2 mo", "3.4"); a floor like "15+ hours" or "15 hours/week" is not one. */
function amount(text: string): number | null {
  const m = /^\$?(-?[\d,]*\.?\d+)\s*(k|M)?\s*(%|mo|pts?)?$/.exec(text.trim())
  if (!m) return null
  const scale = m[2] === 'k' ? 1e3 : m[2] === 'M' ? 1e6 : 1
  return Number((m[1] as string).replace(/,/g, '')) * scale
}

function improvementError(row: {
  metric: string
  before: string
  after: string
  improvement: string
}): string | null {
  const claimed = amount(row.improvement)
  // "15 hours/week" -> "10 hours saved weekly": the after side is the amount
  // saved, so the claim is saved / before (owner-confirmed exact, 2026-12-04).
  if (/\bsaved\b/i.test(row.after) && claimed !== null) {
    const lead = (t: string) =>
      Number(/^\$?([\d.,]+)/.exec(t.trim())?.[1]?.replace(/,/g, '') ?? NaN)
    const expected = Math.round((lead(row.after) / lead(row.before)) * 100)
    return expected === claimed
      ? null
      : `${row.metric}: ${row.after} of ${row.before} is ${expected}, claims ${row.improvement}`
  }
  const before = amount(row.before)
  const after = amount(row.after)
  if (before === null || after === null || claimed === null || before === 0) return null
  const expected = /pts?\b/.test(row.improvement)
    ? Math.round(Math.abs(after - before))
    : Math.round((Math.abs(after - before) / Math.abs(before)) * 100)
  return expected === claimed
    ? null
    : `${row.metric}: ${row.before} -> ${row.after} is ${expected}, claims ${row.improvement}`
}

describe('results improvements match their before/after', () => {
  it('a "saved" row claims saved / before', () => {
    const row = {
      metric: 'Manual Reporting Time',
      before: '15 hours/week',
      after: '10 hours saved weekly',
    }
    expect(improvementError({ ...row, improvement: '67%' })).toBeNull()
    expect(improvementError({ ...row, improvement: '65%' })).toMatch(/is 67, claims 65%/)
  })

  it('skips a row whose sides are different quantities', () => {
    expect(
      improvementError({
        metric: 'X',
        before: '15+ hours/week',
        after: 'Weekly',
        improvement: '50%',
      })
    ).toBeNull()
  })

  it('flags a misrounded claim and passes the true one (controls)', () => {
    const row = { metric: 'Win Rate', before: '52%', after: '70%' }
    expect(improvementError({ ...row, improvement: '34%' })).toMatch(/is 35, claims 34%/)
    expect(improvementError({ ...row, improvement: '35%' })).toBeNull()
    expect(
      improvementError({ metric: 'A', before: '63%', after: '94%', improvement: '31 pts' })
    ).toBeNull()
    expect(
      improvementError({ metric: 'C', before: '$247', after: '$168', improvement: '32%' })
    ).toBeNull()
  })

  it('every showcase row is checked or a placeholder, and none is wrong', () => {
    let checked = 0
    const errors: string[] = []
    for (const p of showcaseProjects) {
      for (const row of p.results) {
        const error = improvementError(row)
        if (error) errors.push(`${p.slug} ${error}`)
        if (
          (amount(row.before) !== null && amount(row.after) !== null) ||
          /\bsaved\b/i.test(row.after)
        )
          checked++
      }
    }
    expect(errors).toEqual([])
    expect(checked).toBeGreaterThanOrEqual(18)
  })
})
