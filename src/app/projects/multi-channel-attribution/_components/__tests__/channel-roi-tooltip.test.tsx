// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { ChannelTooltipContent, channelTooltipRows } from '../ChannelROIChart'
import { chartCssVars } from '@/lib/charts'

const point = {
  channel: 'Direct Traffic',
  attribution: 12.0,
  roi: 999,
  displayROI: 50,
  cost: 0,
  revenue: 1890000,
  size: 987,
}

describe('ChannelROIChart tooltip', () => {
  it('labels the channel once and gives each figure its own row', () => {
    // Recharts hands a scatter point's tooltip one payload entry per axis.
    const { container } = render(
      <ChannelTooltipContent active payload={[{ payload: point }, { payload: point }]} />
    )
    expect(container.querySelector('.recharts-tooltip-label')?.textContent).toBe('Direct Traffic')
    const names = [...container.querySelectorAll('.recharts-tooltip-item-name')].map(
      (n) => n.textContent
    )
    expect(names).toEqual(['Attribution', 'ROI', 'Cost', 'Revenue', 'Conversions'])
    const values = [...container.querySelectorAll('.recharts-tooltip-item-value')].map(
      (n) => n.textContent
    )
    expect(values).toEqual(['12%', '∞', '$0', '$1.9M', '987'])
  })

  it('keeps row text on the neutral tooltip token', () => {
    const { container } = render(<ChannelTooltipContent active payload={[{ payload: point }]} />)
    for (const item of container.querySelectorAll<HTMLElement>('.recharts-tooltip-item')) {
      expect(item.style.color).toBe(chartCssVars.textStrong)
    }
  })

  it('renders nothing when inactive', () => {
    const { container } = render(<ChannelTooltipContent payload={[{ payload: point }]} />)
    expect(container.innerHTML).toBe('')
  })

  it('formats a finite ROI with an x', () => {
    const rows = channelTooltipRows({ ...point, roi: 8.2 })
    expect(rows.find((r) => r.name === 'ROI')?.value).toBe('8.2x')
  })
})
