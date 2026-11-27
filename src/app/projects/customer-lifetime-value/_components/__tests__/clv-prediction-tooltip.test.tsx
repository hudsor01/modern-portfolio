// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { PredictionTooltipContent } from '../CLVPredictionChart'
import { chartCssVars } from '@/lib/charts'

const point = { predicted: 2300, actual: 2280, segment: 'Champions', accuracy: 99.1 }

describe('CLVPredictionChart tooltip', () => {
  it('shows the segment and human-named, formatted rows', () => {
    const { container } = render(
      <PredictionTooltipContent active payload={[{ payload: point }, { payload: point }]} />
    )
    expect(container.querySelector('.recharts-tooltip-label')?.textContent).toBe(
      'Segment: Champions'
    )
    const rows = [...container.querySelectorAll('.recharts-tooltip-item')].map(
      (li) => li.textContent
    )
    expect(rows).toEqual(['Predicted CLV : $2.3K', 'Actual CLV : $2.3K', 'Accuracy : 99.1%'])
    for (const item of container.querySelectorAll<HTMLElement>('.recharts-tooltip-item')) {
      expect(item.style.color).toBe(chartCssVars.textStrong)
    }
  })

  it('renders nothing when inactive', () => {
    const { container } = render(<PredictionTooltipContent payload={[{ payload: point }]} />)
    expect(container.innerHTML).toBe('')
  })
})
