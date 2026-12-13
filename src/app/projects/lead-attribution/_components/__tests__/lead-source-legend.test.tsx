// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { LeadSourceLegend } from '../LeadSourceLegend'

afterEach(cleanup)

describe('LeadSourceLegend', () => {
  it('shows one-decimal shares of the total', () => {
    const { container } = render(
      <LeadSourceLegend
        data={[
          { name: 'Organic', value: 1, growth: '+1%' },
          { name: 'Paid', value: 2, growth: '+2%' },
        ]}
      />
    )
    expect(container.textContent).toContain('33.3% • +1%')
    expect(container.textContent).toContain('66.7% • +2%')
  })

  it('never renders NaN% when every value is zero', () => {
    const { container } = render(
      <LeadSourceLegend
        data={[
          { name: 'Organic', value: 0, growth: '+0%' },
          { name: 'Paid', value: 0, growth: '+0%' },
        ]}
      />
    )
    expect(container.textContent).not.toContain('NaN')
    expect(container.textContent).toContain('0.0% • +0%')
  })
})
