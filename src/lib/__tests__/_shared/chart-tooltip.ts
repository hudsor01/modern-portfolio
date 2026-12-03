import { expect } from 'vitest'

// Every row of a rendered Recharts tooltip carries the given text colour. The colour (a token from
// `chartCssVars`) is the caller's oracle.
export function expectTooltipItemColor(container: HTMLElement, color: string) {
  for (const item of container.querySelectorAll<HTMLElement>('.recharts-tooltip-item')) {
    expect(item.style.color).toBe(color)
  }
}
