// @vitest-environment jsdom
// Fizz-only suite, kept in its own file so no client render follows a Fizz render in one realm.
import { describe, expect, it } from 'vitest'
import { prerenderWithQuery } from '@/lib/__tests__/_shared/prerender'
import { PipelineCoverageCalculatorUrl } from '../pipeline-coverage-calculator-url'

describe('calculator prerender', () => {
  it('is the defaults with no Copy link whatever the query says', async () => {
    const { html, errors } = await prerenderWithQuery(
      '?target=2500000&win=40',
      <PipelineCoverageCalculatorUrl />
    )
    expect(errors).toEqual([])
    expect(html).toMatch(/<!--\$!--><template data-dgst=""/)
    expect(html).toContain('value="1,000,000"')
    expect(html).toContain('value="25"')
    expect(html).not.toContain('Copy link')
  })
})
