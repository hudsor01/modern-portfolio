import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

/**
 * Pipeline coverage calculator validation (F-17): letters (incl. 1e6, 5km) read
 * "Enter numbers only" while a negative has its own message, money fields cap at
 * $10B, malformed text in a percent field (validity.badInput) is flagged on that
 * field, an empty or zero required field (target, win rate) is flagged on the
 * field too, the results panel names and focuses the failing field, and extreme
 * inputs render as a ceiling ("$1T+") rather than an absurd figure. Values are
 * never silently rewritten, and typing mid-string keeps the caret on the digit.
 */

const NEG = 'Negative amounts are not allowed. Enter a positive number.'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']

/** Types into the target field and checks the text is kept exactly as typed. */
async function typeTarget(page: Page, typed: string) {
  const target = page.getByLabel('Revenue target (this period)')
  await target.fill(typed)
  await expect(target).toHaveValue(typed)
  return target
}

test.describe('pipeline coverage amount validation', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/tools/pipeline-coverage-calculator')
    await page.waitForLoadState('networkidle')
  })

  for (const [typed, message] of [
    ['-5', NEG],
    ['1e6', 'Enter numbers only'],
    ['5km', 'Enter numbers only'],
    ['2.5.5k', 'Use a single decimal point.'],
    ['abc-12,5e3x', 'Enter numbers only'],
    ['10000000001', 'Enter a target up to $10B'],
  ] as const) {
    test(`"${typed}" is flagged, kept as typed and described to assistive tech`, async ({
      page,
    }) => {
      const target = await typeTarget(page, typed)
      await expect(target).toHaveAttribute('aria-invalid', 'true')
      const alert = page.getByRole('alert').filter({ hasText: message })
      await expect(alert).toBeVisible()
      const describedBy = await target.getAttribute('aria-describedby')
      expect(describedBy).toBe(await alert.getAttribute('id'))
      await expect(page.getByText('Fix “Revenue target” to see your coverage.')).toBeVisible()

      const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      expect(results.violations).toEqual([])

      await target.fill('2500000')
      await expect(target).toHaveValue('2,500,000')
      await expect(target).toHaveAttribute('aria-invalid', 'false')
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
    })
  }

  test('letters and a negative give different messages', async ({ page }) => {
    const target = page.getByLabel('Revenue target (this period)')
    const alert = page.locator('main').getByRole('alert')
    await target.fill('abc')
    await expect(alert).toHaveText('Enter numbers only')
    const letters = await alert.innerText()
    await target.fill('-5')
    await expect(alert).toHaveText(NEG)
    expect(await alert.innerText()).not.toBe(letters)
  })

  test('exactly $10B is accepted', async ({ page }) => {
    const target = page.getByLabel('Revenue target (this period)')
    await target.fill('10000000000')
    await expect(target).toHaveValue('10,000,000,000')
    await expect(target).toHaveAttribute('aria-invalid', 'false')
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Your coverage' })).toContainText('4.0×')
  })

  test('malformed win rate is flagged on the percent field', async ({ page }) => {
    const win = page.getByLabel('Win rate')
    await win.fill('')
    await win.pressSequentially('-25e')
    expect(await win.evaluate((e: HTMLInputElement) => e.validity.badInput)).toBe(true)
    await expect(win).toHaveAttribute('aria-invalid', 'true')
    const alert = page.getByRole('alert').filter({ hasText: 'Enter numbers only' })
    await expect(alert).toBeVisible()
    expect(await win.getAttribute('aria-describedby')).toBe(await alert.getAttribute('id'))
    await expect
      .poll(() =>
        win.evaluate((el) => {
          const probe = document.createElement('div')
          probe.style.borderTop = '1px solid var(--color-destructive)'
          document.body.append(probe)
          const destructive = getComputedStyle(probe).borderTopColor
          probe.remove()
          return getComputedStyle(el).borderTopColor === destructive
        })
      )
      .toBe(true)
    await expect(page.getByText('Fix “Win rate” to see your coverage.')).toBeVisible()

    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
    expect(results.violations).toEqual([])

    await page
      .getByRole('region', { name: 'Your coverage' })
      .getByRole('button', { name: 'Win rate' })
      .click()
    await expect(win).toBeFocused()

    await win.fill('30')
    await expect(win).toHaveAttribute('aria-invalid', 'false')
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  })

  // A malformed number input reports value '' just like an empty one, so these
  // keystrokes change validity.badInput without changing the value.
  test('a lone "e" in an empty percent field is flagged, and clearing it drops the flag', async ({
    page,
  }) => {
    const alert = page.locator('main').getByRole('alert')
    const panel = page.getByRole('region', { name: 'Your coverage' })
    const win = page.getByLabel('Win rate')
    await win.fill('')
    await expect(alert).toHaveText('Enter a win rate.')
    await win.press('e')
    expect(await win.evaluate((e: HTMLInputElement) => e.validity.badInput)).toBe(true)
    await expect(alert).toHaveText('Enter numbers only')
    await expect(win).toHaveAttribute('aria-invalid', 'true')
    await expect(panel).toContainText('Fix “Win rate” to see your coverage.')
    await win.press('Backspace')
    expect(await win.evaluate((e: HTMLInputElement) => e.validity.badInput)).toBe(false)
    await expect(alert).toHaveText('Enter a win rate.')
    await win.fill('25')
    await expect(alert).toHaveCount(0)

    const qualified = page.getByLabel('% truly qualified')
    await qualified.fill('')
    await qualified.pressSequentially('-25e')
    await expect(alert).toHaveText('Enter numbers only')
    await expect(qualified).toHaveAttribute('aria-invalid', 'true')
    await qualified.press('ControlOrMeta+a')
    await qualified.press('Delete')
    await expect(qualified).toHaveValue('')
    expect(await qualified.evaluate((e: HTMLInputElement) => e.validity.badInput)).toBe(false)
    await expect(qualified).toHaveAttribute('aria-invalid', 'false')
    await expect(alert).toHaveCount(0)
    await expect(panel).toContainText('Required coverage')
  })

  test('an empty required field is flagged on the field and named in the panel', async ({
    page,
  }) => {
    const alert = page.locator('main').getByRole('alert')
    const target = page.getByLabel('Revenue target (this period)')
    await target.fill('')
    await expect(target).toHaveAttribute('aria-invalid', 'true')
    await expect(alert).toHaveText('Enter a revenue target greater than $0.')
    await expect(page.getByText('Fix “Revenue target” to see your coverage.')).toBeVisible()

    await target.fill('1000000')
    const win = page.getByLabel('Win rate')
    await win.fill('')
    await expect(win).toHaveAttribute('aria-invalid', 'true')
    await expect(alert).toHaveText('Enter a win rate.')
    expect(await win.getAttribute('aria-describedby')).toBe(await alert.getAttribute('id'))
    await page
      .getByRole('region', { name: 'Your coverage' })
      .getByRole('button', { name: 'Win rate' })
      .click()
    await expect(win).toBeFocused()
  })

  test('out-of-range qualified rate is flagged', async ({ page }) => {
    const qualified = page.getByLabel('% truly qualified')
    await qualified.fill('150')
    await expect(qualified).toHaveAttribute('aria-invalid', 'true')
    await expect(
      page.getByRole('alert').filter({ hasText: 'Enter a percentage up to 100%.' })
    ).toBeVisible()
    await expect(page.getByText('Fix “% truly qualified” to see your coverage.')).toBeVisible()
  })

  test('an error is announced once, by the field, and the rate is echoed normalized', async ({
    page,
  }) => {
    const win = page.getByLabel('Win rate')
    const live = page.getByRole('region', { name: 'Your coverage' }).locator('[aria-live="polite"]')
    await win.fill('150')
    await expect(page.locator('main').getByRole('alert')).toHaveCount(1)
    await expect(page.getByText('Fix “Win rate” to see your coverage.')).toBeVisible()
    await expect(live).toHaveText('')
    await win.fill('1e1')
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
    await expect(live).toContainText('at a win rate of 10%')
    await expect(live).not.toContainText('1e1')
  })

  test('a hyphen inside an amount reads as an invalid character', async ({ page }) => {
    const target = page.getByLabel('Revenue target (this period)')
    const alert = page.locator('main').getByRole('alert')
    await target.fill('5-3')
    await expect(alert).toHaveText('Enter numbers only')
    await target.fill('-5')
    await expect(alert).toHaveText(NEG)
  })

  test('extreme inputs never print absurd figures', async ({ page }) => {
    await page.getByLabel('Revenue target (this period)').fill('10000000000')
    await page.getByLabel('Win rate').fill('0.0001')
    const panel = page.getByRole('region', { name: 'Your coverage' })
    await expect(panel).toContainText('$1T+')
    await expect(panel).toContainText('1,000×+')
    await expect(panel).not.toContainText(/[\d,]{5,}T/)
  })

  test('typing a digit mid-string keeps the caret next to it', async ({ page }) => {
    const target = page.getByLabel('Revenue target (this period)')
    await target.fill('999')
    // Place the caret with the selection API: the Home key is a page scroll in
    // macOS Firefox/WebKit, so it would leave the caret at the end there.
    await target.evaluate((e: HTMLInputElement) => {
      e.focus()
      e.setSelectionRange(0, 0)
    })
    await target.press('1')
    await expect(target).toHaveValue('1,999')
    await target.press('2')
    await expect(target).toHaveValue('12,999')
    expect(await target.evaluate((e: HTMLInputElement) => e.selectionStart)).toBe(2)
  })
})

test.describe('shorthand amounts', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/tools/pipeline-coverage-calculator')
    await page.waitForLoadState('networkidle')
  })

  for (const [typed, grouped] of [
    ['2.5M', '2,500,000'],
    ['$2.5M', '2,500,000'],
    ['500k', '500,000'],
    ['2.5m', '2,500,000'],
  ] as const) {
    test(`"${typed}" stays while focused and expands on blur`, async ({ page }) => {
      const target = await typeTarget(page, typed)
      await expect(target).toHaveAttribute('aria-invalid', 'false')
      await target.blur()
      await expect(target).toHaveValue(grouped)
      await expect(target).toHaveAttribute('aria-invalid', 'false')
    })
  }

  test('cap applies after expansion and axe is clean', async ({ page }) => {
    const target = page.getByLabel('Revenue target (this period)')
    await target.fill('10b')
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
    await target.fill('10.1b')
    await expect(
      page.getByRole('alert').filter({ hasText: 'Enter a target up to $10B' })
    ).toBeVisible()
    await target.fill('2.5M')
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
    expect(results.violations).toEqual([])
  })
})
