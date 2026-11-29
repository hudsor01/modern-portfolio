// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import type { PieLabelRenderProps } from 'recharts'
import { neutralPieLabel } from '../pie-label'

describe('neutralPieLabel', () => {
  it('draws the formatted label in the neutral text token, not the slice colour', () => {
    const label = neutralPieLabel((p) => `${p.name} ${Math.round((p.percent ?? 0) * 100)}%`)
    const props = {
      x: 12,
      y: 34,
      textAnchor: 'start',
      name: 'Referral',
      percent: 0.42,
      fill: '#ff0000',
    } as unknown as PieLabelRenderProps
    const { container } = render(<svg>{label(props)}</svg>)
    const text = container.querySelector('text.recharts-pie-label-text')
    expect(text).not.toBeNull()
    expect(text?.getAttribute('fill')).toBe('var(--color-muted-foreground)')
    expect(text?.getAttribute('x')).toBe('12')
    expect(text?.getAttribute('y')).toBe('34')
    expect(text?.getAttribute('text-anchor')).toBe('start')
    expect(text?.textContent).toBe('Referral 42%')
  })
})
