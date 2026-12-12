import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { getOnly } from './_helpers/settle'

/**
 * RevOps maturity scorecard (TOOL-02 / TOOL-03, QA F-18): it opens unanswered
 * with an "N of 16 answered" count, shows no level until every pillar has an
 * answer, names only the tied pillars in tie advice (and no lowest pillar when
 * all four tie), badges no pillar and prescribes no basics once even the lowest
 * pillar is in the Optimized band, resets to unanswered, and makes no percentile
 * or B2B-benchmark claim.
 */

const URL = '/tools/revops-maturity-scorecard'
const PROMPT = 'Answer at least one question in each area to see your level.'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']

/** Radios are sr-only, so click the visible label of the nth option. */
async function answer(page: Page, pillarIndex: number, questionIndex: number, value: number) {
  await page
    .locator('fieldset')
    .nth(pillarIndex)
    .getByRole('radiogroup')
    .nth(questionIndex)
    .locator('label')
    .nth(value - 1)
    .click()
}

/** Answers all 16 questions with the top option ("Fully"). */
async function answerEveryQuestionFully(page: Page) {
  for (let q = 0; q < 4; q++) {
    for (const pillar of [0, 1, 2, 3]) await answer(page, pillar, q, 5)
  }
}

/** Expects the fully answered, Optimized result and returns its "Your next move" block. */
async function optimizedMove(result: Locator): Promise<Locator> {
  await expect(result).toContainText('16 of 16 answered')
  await expect(result).toContainText('Optimized')
  return result.getByText('Your next move').locator('xpath=..')
}

test.describe('revops maturity scorecard', () => {
  let requests: Awaited<ReturnType<typeof getOnly>>

  test.beforeEach(async ({ page }) => {
    requests = await getOnly(page)
    await page.goto(URL)
    await page.waitForLoadState('networkidle')
  })

  // The scorecard runs in the browser: answering never submits anything to the server.
  test.afterEach(() => {
    expect(requests.serverActions).toBe(0)
  })

  test('opens unanswered with no level', async ({ page }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(result).toContainText('0 of 16 answered')
    await expect(result).toContainText(PROMPT)
    await expect(result.getByText('Your next move')).toHaveCount(0)
    await expect(result.getByText(/Overall score/)).toHaveCount(0)
    await expect(page.locator('main')).not.toContainText(/percentile|B2B teams/i)
    const scan = await new AxeBuilder({ page }).withTags(TAGS).analyze()
    expect(scan.violations).toEqual([])
  })

  test('shows a level only once every area has an answer', async ({ page }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    await answer(page, 0, 0, 4)
    await answer(page, 1, 0, 4)
    await answer(page, 2, 0, 4)
    await expect(result).toContainText('3 of 16 answered')
    await expect(result).toContainText(PROMPT)
    await answer(page, 3, 0, 4)
    await expect(result).toContainText('4 of 16 answered')
    await expect(result.getByText(PROMPT)).toHaveCount(0)
    await expect(result).toContainText('Overall score 4.0 / 5')
    await expect(result).toContainText('Managed')
    const scan = await new AxeBuilder({ page }).withTags(TAGS).analyze()
    expect(scan.violations).toEqual([])
  })

  test('tie advice names only the tied pillars', async ({ page }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    for (let q = 0; q < 4; q++) {
      await answer(page, 0, q, 5)
      for (const pillar of [1, 2, 3]) await answer(page, pillar, q, 1)
    }
    const move = result.getByText('Your next move').locator('xpath=..')
    await expect(move).toContainText('Data, Technology and Alignment')
    await expect(move).not.toContainText(/process/i)
  })

  test('an even profile names no lowest pillar', async ({ page }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    await answerEveryQuestionFully(page)
    const move = await optimizedMove(result)
    await expect(move).toContainText('top of the scale')
    await expect(move).not.toContainText(/lowest|tied|document the process|clean the data/i)
    await expect(result.getByText('weakest', { exact: true })).toHaveCount(0)
  })

  test('one "Mostly" in an all-"Fully" profile badges no pillar and prescribes no basics', async ({
    page,
  }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    await answerEveryQuestionFully(page)
    await answer(page, 0, 0, 4)
    const move = await optimizedMove(result)
    await expect(move).toContainText('no weak pillar to fix')
    await expect(move).not.toContainText(
      /lowest|tied|before you buy|document your sales stages|document the process/i
    )
    await expect(result.getByText('weakest', { exact: true })).toHaveCount(0)
  })

  test('a near-Optimized weakest pillar gets refine advice, not the basics', async ({ page }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    for (let q = 0; q < 4; q++) {
      await answer(page, 0, q, 4)
      for (const pillar of [1, 2, 3]) await answer(page, pillar, q, 5)
    }
    await expect(result).toContainText('16 of 16 answered')
    const move = result.getByText('Your next move').locator('xpath=..')
    await expect(move).toContainText('Tighten stage exit criteria and audit them quarterly')
    await expect(move).not.toContainText(/Document your sales stages|before you buy/)
    await expect(result).not.toContainText('Watch out:')
  })

  test('announces the level and advice, not the answered count', async ({ page }) => {
    const live = page.getByRole('region', { name: 'Your result' }).locator('[aria-live]')
    await expect(live).toHaveCount(2)
    await expect(live.first()).toHaveText(`Your maturity level${PROMPT}`)
    await answer(page, 0, 0, 3)
    await expect(live.first()).toHaveText(`Your maturity level${PROMPT}`)
    for (const i of [0, 1]) await expect(live.nth(i)).not.toContainText('answered')
  })

  test('Reset answers returns to unanswered', async ({ page }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    await answer(page, 0, 0, 2)
    await answer(page, 1, 1, 3)
    await page.getByRole('button', { name: 'Reset answers' }).click()
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(result).toContainText('0 of 16 answered')
    await expect(result).toContainText(PROMPT)
  })

  test('a floor pillar keeps the blurb honest (AUD-20)', async ({ page }) => {
    const result = page.getByRole('region', { name: 'Your result' })
    const values = [2, 1, 5, 3]
    for (let q = 0; q < 4; q++) {
      for (const pillar of [0, 1, 2, 3]) await answer(page, pillar, q, values[pillar] as number)
    }
    await expect(result).toContainText('16 of 16 answered')
    await expect(result).toContainText('Defined')
    await expect(result).toContainText(
      'Core motions are documented and mostly followed, but Data is still Ad-hoc, and that caps everything built on it.'
    )
    await expect(result).not.toContainText('You have a working source of truth')
  })
})
