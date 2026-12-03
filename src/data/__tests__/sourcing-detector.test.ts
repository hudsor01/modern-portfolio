// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildCorpusInfo, copyText, extractFigures, isSourcedIn } from './sourcing'

/** True when every figure in `text` is vouched for by the fixture write-up. */
function allSourced(corpus: string, text: string): boolean {
  const info = buildCorpusInfo(corpus)
  const figs = extractFigures(text)
  expect(figs.length).toBeGreaterThan(0)
  return figs.every((f) => isSourcedIn(f, info))
}

describe('typed-figure sourcing detector', () => {
  it('rejects a % figure vouched for only by a bare number', () => {
    expect(allSourced('We closed 94 deals in the quarter', '94%')).toBe(false)
  })

  it('rejects x figure matching only as a substring of a longer figure', () => {
    expect(allSourced('Pipeline coverage reached 14.7x', '4.7x')).toBe(false)
  })

  it('rejects a $ figure matching only as a prefix of a longer token', () => {
    expect(allSourced('Spend of $5Kx was modelled', '$5K')).toBe(false)
  })

  it('accepts the same number with its unit', () => {
    expect(allSourced('Accuracy rose to 94% and coverage to 4.7x', '94%')).toBe(true)
    expect(allSourced('Accuracy rose to 94% and coverage to 4.7x', '4.7x')).toBe(true)
  })

  it('accepts a figure a literal formatter renders', () => {
    expect(allSourced('<b>{formatPercentage(0.94)}</b>', '94%')).toBe(true)
    expect(allSourced('{formatCurrency(8700000, { compact: true })}', '$8.7M')).toBe(true)
  })

  it('accepts a figure whose unit follows a line wrap or a "from X to Y" range', () => {
    expect(allSourced('Finance spent 14.2\n   months on it', '14.2 mo')).toBe(true)
    expect(allSourced('from 8.5 to 2.3 hours weekly', '8.5 hours')).toBe(true)
  })

  it('lets a unit-less structured data field vouch for a typed figure, but not prose', () => {
    expect(allSourced('{ channel: "Partners", margin: 83.2 }', '83.2%')).toBe(true)
    expect(allSourced('Margin was 83.2 across the board', '83.2%')).toBe(false)
  })

  it('does not let a layout, timing or count field vouch for a typed figure', () => {
    expect(allSourced('{ count: 7, columns: 3 }', '7%')).toBe(false)
    expect(allSourced('<Grid columns={3} />', '3x')).toBe(false)
    expect(allSourced('{ delay: 30, strokeWidth: 2 }', '$30')).toBe(false)
    expect(allSourced('Step: 7', '7%')).toBe(false)
    // A metric field still vouches.
    expect(allSourced('{ conversionRate: 7 }', '7%')).toBe(true)
  })

  it('does not let a $ figure be vouched for by a different unit', () => {
    expect(allSourced('It took 247 days', '$247')).toBe(false)
  })
})

describe('narrative corpus reads copy only', () => {
  const narrative = `'use client'
import { HeadedList } from '@/components/projects/shared/narrative'

export function NarrativeSections() {
  return (
    <div className="space-y-3">
      {/* Business Outcomes 3 */}
      <h3>Business Outcomes</h3>
      <ResultCard value="94%" label="Adoption Rate" variant="primary" />
      <HeadedList heading="Strategy Insights" list="relaxed" items={['Grew pipeline 4.7x', <>Saved {formatCurrency(3200000)}</>]} />
    </div>
  )
}`

  it('keeps every character offset and line', () => {
    const copy = copyText(narrative)
    expect(copy).toHaveLength(narrative.length)
    expect(copy.split('\n')).toHaveLength(narrative.split('\n').length)
  })

  it('keeps JSX text, copy attributes, items and rendered expressions', () => {
    const copy = copyText(narrative).replace(/\s+/g, ' ')
    for (const kept of [
      'Business Outcomes',
      '"94%"',
      '"Adoption Rate"',
      '"Strategy Insights"',
      "'Grew pipeline 4.7x'",
      'Saved {formatCurrency(3200000)}',
    ]) {
      expect(copy).toContain(kept)
    }
  })

  it('blanks tags, attribute names, class strings, markup attributes, comments and module code', () => {
    const copy = copyText(narrative)
    for (const gone of [
      'space-y-3',
      'className',
      '<h3>',
      'h3',
      'primary',
      'variant',
      'relaxed',
      'ResultCard',
      'HeadedList',
      'import',
      'use client',
      'NarrativeSections',
      '/*',
    ]) {
      expect(copy).not.toContain(gone)
    }
  })

  it('a bare figure vouched for only by a class token is not sourced', () => {
    // "3" appears only in `space-y-3`, `<h3>` and a comment, beside "Business Outcomes".
    expect(allSourced(narrative, 'Business outcomes within 3 months')).toBe(true)
    expect(allSourced(copyText(narrative), 'Business outcomes within 3 months')).toBe(false)
    expect(allSourced(copyText(narrative), '94% adoption rate')).toBe(true)
  })
})
