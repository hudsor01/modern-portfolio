import { test, expect, type Page } from '@playwright/test'
import { CHART_PAGES, CHART_TOKEN_VARS } from './_helpers/chart-pages'
import { foregroundContrasts, paintSwatches, resolveVars } from './_helpers/contrast'

/**
 * Rendered chart colour contract (Phase 22): chart text >= 4.5:1, legends with no blank,
 * duplicate or invisible entries whose swatches resolve to brand tokens (var() inside SVG),
 * default tooltips with no blank, duplicate or raw-number rows, and token custom
 * properties present in the shipped CSS. Runs on every Playwright project.
 */

const TEXT_FLOOR = 4.5
const SWATCH_FLOOR = 3
const CHANNEL_TOLERANCE = 2
const PER_URL_TIMEOUT_MS = 60_000
const RAW_NUMBER = /^-?\d{5,}(\.\d+)?$/

const CHART_TEXT = [
  '.recharts-wrapper .recharts-cartesian-axis-tick-value',
  '.recharts-wrapper .recharts-label',
  '.recharts-wrapper .recharts-legend-item-text',
  '.recharts-wrapper .recharts-pie-label-text',
].join(', ')

async function settle(page: Page, url: string): Promise<number> {
  await page.goto(url)
  // Next's link prefetches can keep the network busy for tens of seconds on a loaded
  // server; charts, not idleness, are what this spec waits for.
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined)
  const wrappers = page.locator('.recharts-wrapper')
  await wrappers
    .first()
    .waitFor({ state: 'attached', timeout: 5_000 })
    .catch(() => undefined)
  const count = await wrappers.count()
  if (count === 0) return 0
  const surfaces = page.locator('.recharts-wrapper > svg.recharts-surface')
  for (const surface of await surfaces.all()) await expect(surface).toBeVisible()
  if ((await page.locator('.recharts-pie-labels').count()) > 0) {
    await expect(page.locator('.recharts-pie-label-text').first()).toBeAttached()
  }
  return count
}

function near(a: number[], b: number[]): boolean {
  return [0, 1, 2].every((i) => Math.abs((a[i] ?? 0) - (b[i] ?? 0)) <= CHANNEL_TOLERANCE)
}

for (const { slug, urls } of CHART_PAGES) {
  test.describe(`chart colours /projects/${slug}`, () => {
    test('text, legends and tooltips meet the contract', async ({ page }) => {
      test.setTimeout(PER_URL_TIMEOUT_MS * urls.length)
      let rendered = 0
      for (const url of urls) {
        const wrappers = await settle(page, url)
        if (wrappers === 0) continue
        rendered += wrappers

        // (a) axis ticks, axis titles, legend labels, pie labels
        const text = await foregroundContrasts(page.locator(CHART_TEXT))
        for (const t of text) {
          expect(
            t.ratio,
            `${slug} ${url}: "${t.text}" ${t.color} on ${t.backdrop} is ${t.ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(TEXT_FLOOR)
        }

        // (b) legends
        const tokens = Object.values(await resolveVars(page, CHART_TOKEN_VARS)).filter(
          (c): c is [number, number, number, number] => c !== null,
        )
        const legends = page.locator('.recharts-legend-wrapper')
        for (let i = 0; i < (await legends.count()); i++) {
          const items = legends.nth(i).locator('li.recharts-legend-item')
          const labels: string[] = []
          for (let j = 0; j < (await items.count()); j++) {
            const item = items.nth(j)
            const label = ((await item.locator('.recharts-legend-item-text').textContent()) ?? '').trim()
            expect(label, `${slug} ${url}: legend ${i} item ${j} has a blank label`).not.toBe('')
            labels.push(label)
            const swatches = await paintSwatches(item.locator('svg path, svg line, svg rect'))
            expect(swatches.length, `${slug} ${url}: legend "${label}" has no swatch shape`).toBeGreaterThan(0)
            const painted = swatches.filter((s) => s.ratio >= SWATCH_FLOOR)
            expect(
              painted.length,
              `${slug} ${url}: legend "${label}" swatch is invisible (best ratio ${Math.max(...swatches.map((s) => s.ratio)).toFixed(2)})`,
            ).toBeGreaterThan(0)
            const onToken = painted.some((s) =>
              [s.fill, s.stroke].some(
                (c) => c[3] > 0 && tokens.some((tok) => near(c, tok)),
              ),
            )
            expect(
              onToken,
              `${slug} ${url}: legend "${label}" swatch ${JSON.stringify(painted[0])} matches no chart token`,
            ).toBe(true)
          }
          expect(new Set(labels).size, `${slug} ${url}: legend ${i} has duplicate labels ${labels.join(' | ')}`).toBe(labels.length)
        }

        // (c) default tooltips on cartesian charts
        const cartesian = page.locator('.recharts-wrapper:has(.recharts-cartesian-grid)')
        for (let k = 0; k < (await cartesian.count()); k++) {
          const wrapper = cartesian.nth(k)
          const surface = wrapper.locator('> svg.recharts-surface').first()
          await surface.scrollIntoViewIfNeeded()
          const box = await surface.boundingBox()
          if (!box) continue
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
          const tooltip = wrapper.locator('.recharts-default-tooltip')
          const shown = await tooltip
            .first()
            .waitFor({ state: 'visible', timeout: 2000 })
            .then(() => true)
            .catch(() => false)
          if (!shown) continue
          const names = (await tooltip.locator('.recharts-tooltip-item-name').allTextContents()).map((n) => n.trim())
          for (const n of names) expect(n, `${slug} ${url}: chart ${k} tooltip has a blank row name`).not.toBe('')
          expect(new Set(names).size, `${slug} ${url}: chart ${k} tooltip has duplicate rows ${names.join(' | ')}`).toBe(names.length)
          const values = await tooltip.locator('.recharts-tooltip-item-value').allTextContents()
          for (const v of values) {
            expect(v.trim(), `${slug} ${url}: chart ${k} tooltip shows raw number "${v}"`).not.toMatch(RAW_NUMBER)
          }
          const tipText = await foregroundContrasts(
            tooltip.locator('.recharts-tooltip-item, .recharts-tooltip-label'),
          )
          for (const t of tipText) {
            expect(
              t.ratio,
              `${slug} ${url}: chart ${k} tooltip "${t.text}" ${t.color} on ${t.backdrop} is ${t.ratio.toFixed(2)}:1`,
            ).toBeGreaterThanOrEqual(TEXT_FLOOR)
          }
        }
      }
      expect(rendered, `${slug}: no .recharts-wrapper rendered on any of ${urls.join(', ')}`).toBeGreaterThan(0)
    })
  })
}

test('chart tokens are emitted', async ({ page }) => {
  const first = CHART_PAGES[0]?.urls[0]
  expect(first, 'a chart page exists').toBeTruthy()
  await page.goto(first as string)
  // Custom properties are on :root once the stylesheet has loaded; networkidle is not
  // needed and some chart URLs never reach it (prefetch traffic).
  await page.waitForLoadState('load')
  expect(CHART_TOKEN_VARS.length).toBeGreaterThan(0)
  const values = await page.evaluate(
    (names) =>
      names.map((n) => [n, getComputedStyle(document.documentElement).getPropertyValue(n).trim()]),
    CHART_TOKEN_VARS,
  )
  for (const [name, value] of values) {
    expect(value, `${name} is not emitted in the shipped CSS`).not.toBe('')
  }
})

test('contrast helpers fail on a paint they cannot resolve', async ({ page }) => {
  await page.setContent(`
    <svg width="40" height="40">
      <defs>
        <linearGradient id="g"><stop offset="0" stop-color="rgb(0, 0, 255)" stop-opacity="0.3" /></linearGradient>
      </defs>
      <text id="missing" x="0" y="10" fill="url(#nope)">a</text>
      <text id="unpainted" x="0" y="20" fill="none">b</text>
      <rect id="tinted" width="10" height="10" fill="url(#g)" />
    </svg>`)
  await expect(foregroundContrasts(page.locator('#missing'))).rejects.toThrow(/no gradient stop/)
  await expect(foregroundContrasts(page.locator('#unpainted'))).rejects.toThrow(/unparseable paint/)
  const [tinted] = await paintSwatches(page.locator('#tinted'))
  expect(tinted?.fill.slice(0, 3)).toEqual([0, 0, 255])
  expect(tinted?.fill[3]).toBeCloseTo(0.3, 1)
})
