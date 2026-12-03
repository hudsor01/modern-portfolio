import type { Page } from '@playwright/test'

/** The resolved colour of a CSS expression, read through a throwaway probe element. */
export async function resolveColor(page: Page, expression: string): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement('i')
    probe.style.color = value
    document.body.append(probe)
    const resolved = getComputedStyle(probe).color
    probe.remove()
    return resolved
  }, expression)
}
