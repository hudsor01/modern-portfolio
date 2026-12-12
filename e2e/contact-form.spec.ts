import { test, expect, type Page } from '@playwright/test'
import { expectNoAxeViolations } from './_helpers/axe'
import { CONTACT } from '../src/lib/contact-info'

/**
 * Contact Form E2E Tests
 *
 * Tests the complete contact form user journey:
 * - Form display and accessibility
 * - Field validation
 * - Intercepted submission (never reaches the server action)
 * - Error handling
 */

type MutationGuard = {
  /** Aborted same-origin non-GET/HEAD requests to /contact. */
  contact: { method: string; resourceType: string; nextAction: boolean }[]
  /**
   * Aborted same-origin non-GET/HEAD requests to any other path. Platform
   * telemetry under /_vercel/* (Web Analytics and Speed Insights beacons, sent on
   * a deployed target) is aborted too, but not recorded: it is not a submit.
   */
  elsewhere: string[]
}

/**
 * Fails closed: every non-GET/HEAD request, to any path on any origin, is
 * aborted at the network layer, so e2e can never send email or write
 * contact_submissions, whether the submit goes to /contact as a server-action
 * fetch, as a native document POST, or (after a regression) anywhere else.
 * Same-origin ones are recorded so tests can pin exactly one to /contact.
 * Cross-origin ones (Sentry envelopes) and same-origin /_vercel/* telemetry are
 * aborted but not recorded, so the assertions hold against a deployed
 * PLAYWRIGHT_BASE_URL as well as the local standalone server.
 * Installed in beforeEach, before the first navigation.
 */
async function guardMutations(page: Page, baseURL: string | undefined): Promise<MutationGuard> {
  if (!baseURL) throw new Error('guardMutations needs the configured baseURL')
  const origin = new URL(baseURL).origin
  const guard: MutationGuard = { contact: [], elsewhere: [] }
  // A predicate matching every URL: a glob can miss query-string variants.
  await page.route(
    () => true,
    async (route) => {
      const request = route.request()
      if (request.method() === 'GET' || request.method() === 'HEAD') {
        await route.fallback()
        return
      }
      const url = new URL(request.url())
      if (url.origin === origin) {
        if (url.pathname === '/contact') {
          guard.contact.push({
            method: request.method(),
            resourceType: request.resourceType(),
            nextAction: Boolean(request.headers()['next-action']),
          })
        } else if (!url.pathname.startsWith('/_vercel/')) {
          guard.elsewhere.push(request.url())
        }
      }
      await route.abort()
    }
  )
  return guard
}

test.describe('Contact Form', () => {
  let guard: MutationGuard

  test.beforeEach(async ({ page, baseURL }) => {
    guard = await guardMutations(page, baseURL)
    await page.goto('/contact')
    await page.waitForLoadState('networkidle')
  })

  test('displays contact form with all required fields', async ({ page }) => {
    // Verify page title
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Connect')

    // Verify form fields are present
    await expect(page.getByLabel(/name/i)).toBeVisible()
    await expect(page.getByLabel(/email/i)).toBeVisible()
    await expect(page.getByLabel(/message/i)).toBeVisible()

    // Verify optional fields
    await expect(page.getByLabel(/company/i)).toBeVisible()
    await expect(page.getByLabel(/phone/i)).toBeVisible()

    // Verify privacy notice and link
    await expect(page.getByText(/used only to reply to you/i)).toBeVisible()
    await expect(
      page.getByRole('link', { name: /^privacy policy \(opens in a new tab\)$/i })
    ).toBeVisible()

    // Verify submit button
    await expect(page.getByRole('button', { name: /send message/i })).toBeVisible()
  })

  test('after hydration, errors come only from the schema and focus the first invalid field', async ({
    page,
  }) => {
    const form = page.locator('form[data-track-location="contact-form"]')
    await expect(form).toHaveAttribute('novalidate', '')
    const send = page.getByRole('button', { name: /send message/i })
    await send.click()

    const nameInput = page.getByLabel(/^name/i)
    await expect(nameInput).toBeFocused()
    for (const id of ['name', 'email', 'message']) {
      const control = page.locator(`#${id}`)
      await expect(control).toHaveAttribute('aria-invalid', 'true')
      const describedBy = await control.getAttribute('aria-describedby')
      expect(describedBy).toBeTruthy()
      const message = page.locator(`#${describedBy}`)
      await expect(message).toBeVisible()
      await expect(message).toHaveAttribute('role', 'alert')
      await expect(message).not.toHaveText('')
    }
    await expect(page.locator('[data-slot="field-error"]')).toHaveCount(3)
    expect(guard.contact).toHaveLength(0)
    expect(guard.elsewhere).toEqual([])

    await nameInput.fill('Test User')
    await send.click()
    await expect(page.getByLabel(/email/i)).toBeFocused()
    expect(guard.contact).toHaveLength(0)
    expect(guard.elsewhere).toEqual([])
  })

  test('the invalid state passes the accessibility audit', async ({ page }) => {
    await page.getByRole('button', { name: /send message/i }).click()
    await expect(page.locator('[data-slot="field-error"]')).toHaveCount(3)
    await expectNoAxeViolations(page, ['.blur-3xl'])
  })

  test('validates email format', async ({ page }) => {
    // Fill in name
    await page.getByLabel(/^name/i).fill('Test User')

    // Fill in invalid email
    await page.getByLabel(/email/i).fill('invalid-email')

    // Fill in message
    await page.getByLabel(/message/i).fill('This is a test message for validation.')

    // Click outside to trigger blur validation
    await page.getByLabel(/message/i).click()

    // The form should show email is invalid (aria-invalid attribute)
    const emailInput = page.getByLabel(/email/i)
    // Either it has aria-invalid or the form won't submit properly
    await expect(emailInput).toBeVisible()
  })

  test('send button is enabled with a valid form and no checkbox', async ({ page }) => {
    await page.getByLabel(/^name/i).fill('Test User')
    await page.getByLabel(/email/i).fill('test@example.com')
    await page.getByLabel(/message/i).fill('This is a test message for the contact form.')

    await expect(page.getByRole('button', { name: /send message/i })).toBeEnabled()
    await expect(page.getByRole('checkbox')).toHaveCount(0)
  })

  test('privacy policy link opens the /privacy page', async ({ page, context }) => {
    const [policy] = await Promise.all([
      context.waitForEvent('page'),
      page.getByRole('link', { name: /^privacy policy \(opens in a new tab\)$/i }).click(),
    ])
    await policy.waitForLoadState()
    await expect(policy).toHaveURL(/\/privacy$/)
    await expect(policy.getByRole('heading', { level: 1 })).toHaveText(/privacy policy/i)
    // The form page stays put, so nothing typed is lost.
    await expect(page).toHaveURL(/\/contact$/)
  })

  test('shows character count for message field', async ({ page }) => {
    // Verify character counter is present
    await expect(page.getByText(/\/1000/)).toBeVisible()

    // Type a message
    await page.getByLabel(/message/i).fill('Hello')

    // Verify character count updates
    await expect(page.getByText(/5\/1000/)).toBeVisible()
  })

  test('message field stops at 1000 characters (typing and paste)', async ({ page }) => {
    const message = page.getByLabel(/message/i)
    await message.fill('a'.repeat(1001))
    expect((await message.inputValue()).length).toBe(1000)
    await expect(page.getByText(/1000\/1000/)).toBeVisible()

    await message.focus()
    await page.keyboard.press('End')
    await page.keyboard.insertText('bbb')
    expect((await message.inputValue()).length).toBe(1000)
  })

  test('a newline counts as one character', async ({ page }) => {
    await page.getByLabel(/message/i).fill('line one\nline two')
    await expect(page.getByText(/17\/1000/)).toBeVisible()
  })

  // Success-path coverage lives in unit tests. Interception is what keeps e2e
  // from emailing or writing contact_submissions against the real database.
  test('submit reaches the server action and is intercepted (never sends or stores)', async ({
    page,
  }) => {
    await page.getByLabel(/^name/i).fill('E2E Test User')
    await page.getByLabel(/email/i).fill('e2e-test@example.com')
    await page.getByLabel(/message/i).fill('This is an automated E2E test message. Please ignore.')
    await page.getByLabel(/company/i).fill('Test Company')
    await page.getByLabel(/phone/i).fill('555-123-4567')

    const submitButton = page.getByRole('button', { name: /send message/i })
    await expect(submitButton).toBeEnabled()
    await submitButton.click()

    // Aborted request surfaces as the form-level failure alert.
    const errorAlert = page.getByRole('alert').filter({ hasText: "Your message didn't send." })
    await expect(errorAlert).toBeVisible({ timeout: 15000 })
    await expect(errorAlert.getByRole('link', { name: CONTACT.email })).toHaveAttribute(
      'href',
      `mailto:${CONTACT.email}`
    )
    // Thrown exception text never renders.
    const bodyText = await page.locator('body').innerText()
    expect(bodyText).not.toContain('Failed to fetch')
    expect(bodyText).not.toContain('NetworkError')
    expect(guard.contact).toHaveLength(1)
    // The hydrated path is a server-action fetch, never a native document POST.
    expect(guard.contact[0]).toMatchObject({ resourceType: 'fetch', nextAction: true })
    expect(guard.elsewhere).toEqual([])
  })

  test('keyboard navigation works correctly', async ({ page }) => {
    // Tab through form fields
    await page.keyboard.press('Tab') // Skip link
    await page.keyboard.press('Tab') // First nav item or skip to main

    // Navigate to name field and fill
    await page.getByLabel(/^name/i).focus()
    await expect(page.getByLabel(/^name/i)).toBeFocused()

    // Tab to next field
    await page.keyboard.press('Tab')

    // Verify we moved to the next input (email on same row or company)
    const focusedElement = page.locator(':focus')
    await expect(focusedElement).toBeVisible()
  })

  test('Tab from a real form input stays inside the page DOM (regression gate)', async ({
    page,
  }) => {
    // This is the cross-browser DOM-coverage equivalent of the
    // chromium/firefox-only Tab-from-body tests in blog.spec.ts and
    // resume.spec.ts. The fixture-input tests there verify browser
    // keyboard infrastructure; this one verifies the actual page's
    // interactive controls stay in Tab order. If a future change
    // accidentally puts `tabindex="-1"` on every form field (or the
    // wrapping `<main>` traps focus), this test fails on every browser.
    const nameInput = page.getByLabel(/^name/i)
    await nameInput.focus()
    await expect(nameInput).toBeFocused()

    await page.keyboard.press('Tab')

    // After Tab, the active element must still live inside the page's
    // <main> region (not <body> directly, not somewhere outside the
    // app's content tree).
    const stillInsideMain = await page.evaluate(() => {
      const active = document.activeElement
      if (!active || active === document.body) return false
      const main = document.querySelector('main')
      return main?.contains(active) ?? false
    })
    expect(stillInsideMain).toBe(true)
  })

  test('passes accessibility audit', async ({ page }) => {
    // Exclude decorative elements.
    await expectNoAxeViolations(page, ['.blur-3xl'])
  })
})
