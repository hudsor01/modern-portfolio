// @vitest-environment jsdom
// Fizz-only suite, kept in its own file so no client render follows a Fizz render in one realm.
import { describe, expect, it } from 'vitest'
import { prerenderWithQuery } from '@/lib/__tests__/_shared/prerender'
import { RevOpsMaturityScorecardUrl } from '../revops-maturity-scorecard-url'

const CODE = '2222111155553333'

describe('scorecard prerender', () => {
  it('is the empty scorecard with no Copy link whatever the query says', async () => {
    const { html, errors } = await prerenderWithQuery(`?a=${CODE}`, <RevOpsMaturityScorecardUrl />)
    expect(errors).toEqual([])
    expect(html).toMatch(/<!--\$!--><template data-dgst=""/)
    expect(new DOMParser().parseFromString(html, 'text/html').body.textContent).toContain(
      '0 of 16 answered'
    )
    expect(html).not.toContain('Copy link')
  })
})
