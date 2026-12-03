import { type APIRequestContext, type APIResponse, expect } from '@playwright/test'
import { RESUME_PDF_PATH } from '../../src/lib/resume-pdf'

/**
 * Fetches the résumé PDF and checks the carve-out headers every PDF consumer pins: 200,
 * the given X-Frame-Options and X-Robots-Tag, and no CSP at all. The expected values are
 * the caller's oracle. Returns the response for further checks.
 */
export async function fetchResumePdf(
  request: APIRequestContext,
  expected: { frameOptions: string; robotsTag: string },
): Promise<APIResponse> {
  const response = await request.get(RESUME_PDF_PATH)
  expect(response.status()).toBe(200)
  expect(response.headers()['x-frame-options']).toBe(expected.frameOptions)
  expect(response.headers()['x-robots-tag']).toBe(expected.robotsTag)
  expect(response.headers()['content-security-policy']).toBeUndefined()
  return response
}
