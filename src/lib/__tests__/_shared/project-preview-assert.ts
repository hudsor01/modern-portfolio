import { expect } from 'vitest'

// Assertions on the generated project preview that the card, the preview component and the detail
// page boundary all repeat. The expected label pattern stays in each test and comes in as an argument.

// One `role="img"` preview whose label matches `label`, and no raster `<img>`.
export function expectSinglePreviewImage(container: HTMLElement, label: RegExp) {
  const imgs = container.querySelectorAll('[role="img"]')
  expect(imgs.length).toBe(1)
  expect(imgs[0]?.getAttribute('aria-label')).toMatch(label)
  expect(container.querySelector('img')).toBeNull()
}

// The decorative Before/After legend of a paired preview.
export function expectBeforeAfterLegend(container: HTMLElement) {
  const legend = container.querySelector('[data-slot="preview-legend"]')
  expect(legend?.getAttribute('aria-hidden')).toBe('true')
  expect(legend?.textContent).toContain('Before')
  expect(legend?.textContent).toContain('After')
}
