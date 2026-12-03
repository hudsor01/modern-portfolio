import { expect } from 'vitest'

// The rendered Recharts tooltip has at least one row, and every row carries the given text colour.
// The colour (a token from `chartCssVars`) is the caller's oracle. Zero rows fails, so a tooltip that
// renders nothing can never pass vacuously.
export function expectTooltipItemColor(container: HTMLElement, color: string) {
  const items = container.querySelectorAll<HTMLElement>('.recharts-tooltip-item')
  expect(items.length).toBeGreaterThan(0)
  for (const item of items) {
    expect(item.style.color).toBe(color)
  }
}
