import { expect, type Page } from '@playwright/test'
import { postCards } from './blog'

/**
 * Opens the blog index (waiting for `waitUntil`) and returns the first post's href,
 * asserting it is a post path.
 */
export async function firstPostHref(
  page: Page,
  waitUntil: 'load' | 'networkidle' = 'load',
): Promise<string> {
  await page.goto('/blog')
  await page.waitForLoadState(waitUntil)
  const href = (await postCards(page).first().getAttribute('href')) ?? ''
  expect(href).toMatch(/^\/blog\/[^/]+$/)
  return href
}
