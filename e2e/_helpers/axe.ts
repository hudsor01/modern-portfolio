import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/**
 * Runs axe (WCAG 2 A/AA + 2.1 AA) on the current page with `excludes` left
 * out, logs any violations for debugging and expects none.
 */
export async function expectNoAxeViolations(page: Page, excludes: string[]): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
  for (const selector of excludes) builder = builder.exclude(selector)
  const results = await builder.analyze()

  if (results.violations.length > 0) {
    console.log('Accessibility violations:', JSON.stringify(results.violations, null, 2))
  }

  expect(results.violations).toHaveLength(0)
}
