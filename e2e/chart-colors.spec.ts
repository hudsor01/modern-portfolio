import { test, expect, type Locator, type Page } from '@playwright/test'
import { hexToRgb, MIN_DELTA_E, srgbToOklab } from '../src/lib/__tests__/color-math'
import {
  CHART_PAGES,
  CHART_SKELETON,
  CHART_TINTS,
  CHART_TOKEN_VARS,
  type ChartUrl,
} from './_helpers/chart-pages'
import {
  foregroundContrasts,
  paintSwatches,
  resolveColors,
  resolveVars,
} from './_helpers/contrast'

/**
 * Rendered chart colour contract (Phase 22): chart text >= 4.5:1, legends with no blank,
 * duplicate or invisible entries whose swatches resolve to brand tokens or chartTints
 * (var() inside SVG) and are at least MIN_DELTA_E apart in OKLab as shown, a tooltip on every chart (default or custom content) with no
 * blank, duplicate, raw-number or raw-dataKey rows and legible text, and token custom
 * properties present in the shipped CSS. Every URL is measured only after it renders
 * the charts its source declares (chart-pages.ts). Runs on every Playwright project.
 */

const TEXT_FLOOR = 4.5
const SWATCH_FLOOR = 3
const CHANNEL_TOLERANCE = 2
const PER_URL_TIMEOUT_MS = 60_000
const RAW_NUMBER = /^-?\d{5,}(\.\d+)?$/

/** True when any whitespace-separated token of `text` (edge punctuation aside) is a raw number. */
function showsRawNumber(text: string): boolean {
  return text
    .split(/\s+/)
    .some((token) => RAW_NUMBER.test(token.replace(/^[([{]+|[)\]},;.]+$/g, '')))
}

const CHART_TEXT = [
  '.recharts-wrapper .recharts-cartesian-axis-tick-value',
  '.recharts-wrapper .recharts-label',
  // Legends by their wrapper: a chart may draw Recharts' legend beside its SVG.
  '.recharts-legend-wrapper .recharts-legend-item-text',
  '.recharts-wrapper .recharts-pie-label-text',
  '.recharts-wrapper .recharts-polar-angle-axis-tick-value',
  '.recharts-wrapper .recharts-polar-radius-axis-tick-value',
].join(', ')

/**
 * Tabs that render no chart (source and page agree), each with the reason. Every other
 * URL must render the charts its source declares; a tab that loses its chart fails.
 */
const CHARTLESS = new Map<string, string>([
  ['/projects/cac-unit-economics?tab=channels', 'channel CAC/LTV data table'],
  ['/projects/cac-unit-economics?tab=products', 'product metric cards'],
  ['/projects/commission-optimization?tab=automation', 'automation metric cards'],
  ['/projects/customer-lifetime-value?tab=predictions', 'predictive metric cards'],
  ['/projects/multi-channel-attribution?tab=models', 'attribution model data table'],
  ['/projects/partner-performance?tab=tiers', 'partner tier data table'],
  ['/projects/partner-performance?tab=top-performers', 'top partner cards'],
  ['/projects/revenue-operations-center?tab=operations', 'operational metric cards'],
])

const SETTLE_TIMEOUT_MS = 20_000

/**
 * Load `url` and wait until it shows exactly what its source declares: no ChartSkeleton
 * left (each chart is its own dynamic() chunk), `charts` wrappers with visible surfaces,
 * and, because Recharts draws pie labels only after the entrance animation, a label on
 * every sector of each of the `labelledPies` labelled pies.
 */
async function settle(page: Page, { url, charts, labelledPies }: ChartUrl): Promise<void> {
  await page.goto(url)
  await page.waitForLoadState('load')
  await expect
    .poll(() => page.locator(CHART_SKELETON).count(), {
      message: `${url}: chart skeletons still showing`,
      timeout: SETTLE_TIMEOUT_MS,
    })
    .toBe(0)
  const wrappers = page.locator('.recharts-wrapper')
  await expect
    .poll(() => wrappers.count(), {
      message: `${url}: expected ${charts} rendered charts`,
      timeout: SETTLE_TIMEOUT_MS,
    })
    .toBe(charts)
  for (const surface of await page.locator('.recharts-wrapper > svg.recharts-surface').all()) {
    await expect(surface).toBeVisible()
  }
  const labelled = page.locator('.recharts-wrapper:has(.recharts-pie-label-text)')
  await expect
    .poll(() => labelled.count(), {
      message: `${url}: expected ${labelledPies} pies with data labels`,
      timeout: SETTLE_TIMEOUT_MS,
    })
    .toBe(labelledPies)
  for (const pie of await labelled.all()) {
    const sectors = await pie.locator('.recharts-pie-sector').count()
    await expect(pie.locator('.recharts-pie-label-text'), `${url}: one label per sector`).toHaveCount(
      sectors,
    )
  }
  expect(await wrappers.count(), `${url}: chart count changed while settling`).toBe(charts)
}

/**
 * Legend entries whose swatch may repeat another entry's colour: `chart title|label`.
 * Recharts' legend icon ignores fillOpacity, so a tinted range band shows its line's
 * colour; the label tells them apart.
 */
const SAME_SWATCH = new Map<string, { slug: string; reason: string }>([
  [
    'CLV Trend Analysis & Forecasting|Confidence Interval',
    {
      slug: 'customer-lifetime-value',
      reason: 'owner-accepted IN-05: band swatch is the predicted-CLV colour without its fillOpacity',
    },
  ],
  [
    'Revenue Forecasting & Accuracy Analysis|Confidence Interval',
    {
      slug: 'revenue-operations-center',
      reason: 'owner-accepted IN-05: band swatch is the forecast colour without its fillOpacity',
    },
  ],
])

/** Charts that render no tooltip, by chart title, each with the reason. None today. */
const NO_TOOLTIP = new Map<string, string>()

/** A camelCase / lowercase identifier: a dataKey shown where a human name belongs. */
const RAW_KEY = /^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)*$/
const RAW_KEY_ROW = /^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)*\s*:/
/** A ChartTooltipContent row (src/components/ui/chart.tsx). */
const TIP_ITEM = '[data-slot="chart-tooltip-item"]'

/**
 * What is wrong with the rows of a visible tooltip (empty when nothing is):
 * - Recharts' default content: `.recharts-tooltip-item` rows with name and value spans.
 * - ChartTooltipContent (src/components/ui/chart.tsx): one TIP_ITEM per series. A default
 *   item puts its name and value in separate slots, which render on separate lines; a
 *   formatter item is the formatter's one line, read from its text nodes (leafText, so
 *   nested spans stay separate words): "Name: value", or with no colon ("Name value",
 *   `<span><span>{name}</span><span>{value}</span></span>`) the whole line is the value
 *   and its first word the name checked for a raw dataKey.
 * - Other custom content (LeadSourceTooltip): every rendered line (blockLines) is a whole row.
 * Names must not be raw dataKeys, and no word of a value may be a raw number; each is
 * reported once per row. Duplicates compare whole rows (name and value), so two series
 * that share a value are not duplicates.
 */
async function tooltipProblems(tipBox: Locator): Promise<string[]> {
  const problems: string[] = []
  const rows: string[] = []
  const names: string[] = []
  const add = (name: string, value: string, row = `${name}: ${value}`, key = name) => {
    if (RAW_KEY.test(key)) problems.push(`row is named by a raw dataKey "${key}"`)
    if (showsRawNumber(value)) problems.push(`row "${row}" shows a raw number`)
    names.push(name)
    rows.push(row)
  }
  const defaults = tipBox.locator('.recharts-default-tooltip')
  if ((await defaults.count()) > 0) {
    for (const item of await defaults.locator('.recharts-tooltip-item').all()) {
      const name = ((await item.locator('.recharts-tooltip-item-name').textContent()) ?? '').trim()
      const value = ((await item.locator('.recharts-tooltip-item-value').textContent()) ?? '').trim()
      add(name, value, (await item.innerText()).trim())
    }
  } else if ((await tipBox.locator(TIP_ITEM).count()) > 0) {
    for (const item of await tipBox.locator(TIP_ITEM).all()) {
      const nameSlot = item.locator('[data-slot="chart-tooltip-name"]')
      if ((await nameSlot.count()) > 0) {
        const valueSlot = item.locator('[data-slot="chart-tooltip-value"]')
        add(
          ((await nameSlot.textContent()) ?? '').trim(),
          (await valueSlot.count()) > 0 ? ((await valueSlot.textContent()) ?? '').trim() : '',
        )
        continue
      }
      const line = (await leafText(item)).replace(/\s+/g, ' ').trim()
      const colon = line.indexOf(':')
      if (colon === -1) add(line, line, line, line.split(' ')[0] ?? '')
      else add(line.slice(0, colon).trim(), line.slice(colon + 1).trim(), line)
    }
    for (const label of await tipBox.locator('[data-slot="chart-tooltip-label"]').allTextContents()) {
      if (RAW_NUMBER.test(label.trim())) problems.push(`label "${label.trim()}" is a raw number`)
    }
  } else {
    for (const line of (await blockLines(tipBox)).map((r) => r.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
      if (RAW_KEY_ROW.test(line)) problems.push(`row "${line}" is named by a raw dataKey`)
      add(line, line, line)
    }
  }
  if (rows.length === 0) problems.push('no rows')
  if (names.some((n) => n === '')) problems.push('a blank row')
  if (new Set(rows).size !== rows.length) problems.push(`duplicate rows ${rows.join(' | ')}`)
  if (new Set(names).size !== names.length) problems.push(`duplicate row names ${names.join(' | ')}`)
  return problems
}

/**
 * Text of every text node under `el`, each trimmed, joined by a space. innerText runs
 * adjacent inline elements together (`<span>Revenue</span><span>1234567</span>` reads
 * "Revenue1234567" in every engine), which would hide a raw number inside a word.
 */
async function leafText(el: Locator): Promise<string> {
  return el.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    const parts: string[] = []
    while (walker.nextNode()) {
      const text = (walker.currentNode.textContent ?? '').trim()
      if (text) parts.push(text)
    }
    return parts.join(' ')
  })
}

/**
 * The rendered lines of `el`: the text nodes of each nearest block-level box (flex and
 * grid items included, as layout blockifies them), joined by a space, in document order.
 */
async function blockLines(el: Locator): Promise<string[]> {
  return el.evaluate((root) => {
    const lines = new Map<Element, string[]>()
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const text = (walker.currentNode.textContent ?? '').trim()
      if (!text) continue
      let block = walker.currentNode.parentElement ?? root
      while (block !== root && getComputedStyle(block).display.startsWith('inline')) {
        block = block.parentElement ?? root
      }
      lines.set(block, [...(lines.get(block) ?? []), text])
    }
    return [...lines.values()].map((parts) => parts.join(' '))
  })
}

/** Title of the chart card holding `el` (ChartHeader's `data-slot="chart-title"`). */
async function chartTitle(el: Locator): Promise<string> {
  return el.evaluate((node) => {
    for (let n: Element | null = node; n; n = n.parentElement) {
      const title = n.querySelector('[data-slot="chart-title"]')
      if (title) return (title.textContent ?? '').trim()
    }
    return '(untitled chart)'
  })
}

/** Recharts shows a tooltip by making its wrapper visible with content in it. */
async function tooltipVisible(wrapper: Locator): Promise<boolean> {
  return wrapper.evaluate((node) => {
    const tip = node.querySelector<HTMLElement>('.recharts-tooltip-wrapper')
    return !!tip && getComputedStyle(tip).visibility === 'visible' && tip.innerText.trim() !== ''
  })
}

/**
 * Viewport points to hover, best first: inside a pie sector or scatter symbol (item
 * tooltips), then across the plot area (axis tooltips, radar). A point counts only if it
 * is inside the shape's fill and the shape is what the pointer would hit there.
 */
async function hoverPoints(wrapper: Locator): Promise<Array<{ x: number; y: number }>> {
  return wrapper.evaluate((root) => {
    const points: Array<{ x: number; y: number }> = []
    const shapes = [
      ...root.querySelectorAll<SVGGeometryElement>('.recharts-pie-sector path'),
      ...root.querySelectorAll<SVGGeometryElement>('.recharts-scatter-symbol path'),
    ].slice(0, 6)
    for (const shape of shapes) {
      const box = shape.getBBox()
      const ctm = shape.getScreenCTM()
      if (!ctm) continue
      const steps = [0.5, 0.35, 0.65, 0.2, 0.8]
      found: for (const fy of steps) {
        for (const fx of steps) {
          const local = new DOMPoint(box.x + box.width * fx, box.y + box.height * fy)
          if (!shape.isPointInFill(local)) continue
          const screen = local.matrixTransform(ctm)
          const hit = document.elementFromPoint(screen.x, screen.y)
          if (hit && (hit === shape || shape.parentElement?.contains(hit))) {
            points.push({ x: screen.x, y: screen.y })
            break found
          }
        }
      }
    }
    const area =
      root.querySelector('.recharts-cartesian-grid') ??
      root.querySelector('.recharts-polar-grid') ??
      root.querySelector('svg.recharts-surface')
    if (area) {
      const r = area.getBoundingClientRect()
      for (const [fx, fy] of [
        [0.5, 0.5],
        [0.5, 0.3],
        [0.3, 0.5],
        [0.7, 0.6],
      ] as const) {
        points.push({ x: r.left + r.width * fx, y: r.top + r.height * fy })
      }
    }
    return points
  })
}

/** Two swatch paints within the channel tolerance and alpha 0.05 of each other. */
function samePaint(a: number[], b: number[]): boolean {
  return near(a, b) && Math.abs((a[3] ?? 1) - (b[3] ?? 1)) < 0.05
}

/** OKLab distance between two browser-computed OKLab colours. */
function deltaE(a: readonly number[], b: readonly number[]): number {
  return Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0))
}

function near(a: number[], b: number[]): boolean {
  return [0, 1, 2].every((i) => Math.abs((a[i] ?? 0) - (b[i] ?? 0)) <= CHANNEL_TOLERANCE)
}

for (const { slug, urls } of CHART_PAGES) {
  test.describe(`chart colours /projects/${slug}`, () => {
    test('text, legends and tooltips meet the contract', async ({ page }) => {
      test.setTimeout(PER_URL_TIMEOUT_MS * urls.length)
      const usedSameSwatch = new Set<string>()
      for (const target of urls) {
        const { url, charts } = target
        expect(
          charts === 0,
          `${url}: ${charts === 0 ? 'renders no chart but is not listed in CHARTLESS' : 'renders charts but is listed in CHARTLESS'}`,
        ).toBe(CHARTLESS.has(url))
        await settle(page, target)
        if (charts === 0) continue

        // (a) cartesian and polar axis ticks, axis titles, legend labels, pie labels
        const text = await foregroundContrasts(page.locator(CHART_TEXT))
        // Recharts' polar tick-value classes are what puts radar ticks in the sweep above.
        const polarAxes = page.locator(
          '.recharts-wrapper :is(.recharts-polar-angle-axis, .recharts-polar-radius-axis)',
        )
        if ((await polarAxes.count()) > 0) {
          const polarTicks = page.locator(
            '.recharts-wrapper :is(.recharts-polar-angle-axis-tick-value, .recharts-polar-radius-axis-tick-value)',
          )
          expect(await polarTicks.count(), `${slug} ${url}: polar tick text not found`).toBeGreaterThan(0)
        }
        for (const t of text) {
          expect(
            t.ratio,
            `${slug} ${url}: "${t.text}" ${t.color} on ${t.backdrop} is ${t.ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(TEXT_FLOOR)
        }

        // (b) legends: labelled, visible, token swatches, one distinct swatch per entry
        const tokens = [
          ...Object.values(await resolveVars(page, CHART_TOKEN_VARS)).filter(
            (c): c is [number, number, number, number] => c !== null,
          ),
          ...Object.values(await resolveColors(page, CHART_TINTS)),
        ]
        const legends = page.locator('.recharts-legend-wrapper')
        for (let i = 0; i < (await legends.count()); i++) {
          const legend = legends.nth(i)
          const title = await chartTitle(legend)
          const items = legend.locator('li.recharts-legend-item')
          const entries: Array<{ label: string; paint: number[]; lab: number[] }> = []
          for (let j = 0; j < (await items.count()); j++) {
            const item = items.nth(j)
            const label = ((await item.locator('.recharts-legend-item-text').textContent()) ?? '').trim()
            expect(label, `${slug} ${url}: legend ${i} item ${j} has a blank label`).not.toBe('')
            const swatches = await paintSwatches(item.locator('svg path, svg line, svg rect'))
            expect(swatches.length, `${slug} ${url}: legend "${label}" has no swatch shape`).toBeGreaterThan(0)
            const painted = swatches.filter((s) => s.ratio >= SWATCH_FLOOR)
            expect(
              painted.length,
              `${slug} ${url}: legend "${label}" swatch is invisible (best ratio ${Math.max(...swatches.map((s) => s.ratio)).toFixed(2)})`,
            ).toBeGreaterThan(0)
            const match = painted
              .flatMap((s) => [
                { paint: s.fill, lab: s.fillLab },
                { paint: s.stroke, lab: s.strokeLab },
              ])
              .find((c) => c.paint[3] > 0 && c.lab && tokens.some((tok) => near(c.paint, tok)))
            expect(
              match,
              `${slug} ${url}: legend "${label}" swatch ${JSON.stringify(painted[0])} matches no chart token`,
            ).toBeDefined()
            entries.push({ label, paint: match?.paint as number[], lab: match?.lab as number[] })
          }
          const labels = entries.map((e) => e.label)
          expect(new Set(labels).size, `${slug} ${url}: legend ${i} has duplicate labels ${labels.join(' | ')}`).toBe(labels.length)
          const compared = entries.filter((e) => {
            const key = `${title}|${e.label}`
            if (!SAME_SWATCH.has(key)) return true
            usedSameSwatch.add(key)
            expect(
              entries.some((o) => o !== e && samePaint(o.paint, e.paint)),
              `${slug} ${url}: SAME_SWATCH "${key}" no longer repeats a colour; drop the exemption`,
            ).toBe(true)
            return false
          })
          for (let a = 0; a < compared.length; a++) {
            for (let b = a + 1; b < compared.length; b++) {
              const [x, y] = [compared[a]!, compared[b]!]
              const distance = deltaE(x.lab, y.lab)
              expect(
                distance,
                `${slug} ${url}: "${title}" legend swatches "${x.label}" (${x.paint.join(',')}) and "${y.label}" (${y.paint.join(',')}) are OKLab ΔE ${distance.toFixed(3)} apart`,
              ).toBeGreaterThanOrEqual(MIN_DELTA_E)
            }
          }
        }

        // (c) tooltips: every chart shows one on hover (pie sectors, scatter points and
        // radar/cartesian plot areas), default or custom content
        const wrappers = page.locator('.recharts-wrapper')
        let checked = 0
        let exempted = 0
        for (let k = 0; k < (await wrappers.count()); k++) {
          const wrapper = wrappers.nth(k)
          const title = await chartTitle(wrapper)
          const where = `${slug} ${url}: chart "${title}"`
          const tipBox = wrapper.locator('.recharts-tooltip-wrapper')
          if (NO_TOOLTIP.has(title)) {
            await expect(tipBox, `${where} is listed in NO_TOOLTIP but renders one`).toHaveCount(0)
            exempted++
            continue
          }
          await wrapper.scrollIntoViewIfNeeded()
          let shown = false
          for (const point of await hoverPoints(wrapper)) {
            await page.mouse.move(point.x, point.y)
            shown = await expect
              .poll(() => tooltipVisible(wrapper), { timeout: 1_500 })
              .toBe(true)
              .then(() => true)
              .catch(() => false)
            if (shown) break
          }
          expect(shown, `${where} showed no tooltip on hover`).toBe(true)
          checked++

          const problems = await tooltipProblems(tipBox)
          expect(problems, `${where} tooltip rows`).toEqual([])
          const tipText = await foregroundContrasts(tipBox.locator('*'), { ownTextOnly: true })
          expect(tipText.length, `${where} tooltip text was not measured`).toBeGreaterThan(0)
          for (const t of tipText) {
            expect(
              t.ratio,
              `${where} tooltip "${t.text}" ${t.color} on ${t.backdrop} is ${t.ratio.toFixed(2)}:1`,
            ).toBeGreaterThanOrEqual(TEXT_FLOOR)
          }
          await page.mouse.move(0, 0)
        }
        expect(checked, `${slug} ${url}: no tooltip was checked`).toBeGreaterThan(0)
        expect(checked + exempted, `${slug} ${url}: every chart is tooltip-checked or listed`).toBe(charts)
      }
      for (const [key, { slug: owner }] of SAME_SWATCH) {
        if (owner === slug) {
          expect(usedSameSwatch.has(key), `SAME_SWATCH entry "${key}" matched no legend`).toBe(true)
        }
      }
    })
  })
}

test('tooltip and swatch exemptions carry reasons', () => {
  for (const reason of NO_TOOLTIP.values()) expect(reason.length).toBeGreaterThan(10)
  const slugs = new Set(CHART_PAGES.map((p) => p.slug))
  for (const [key, { slug, reason }] of SAME_SWATCH) {
    expect(slugs.has(slug), `${key}: ${slug} is not a chart page`).toBe(true)
    expect(reason.length, key).toBeGreaterThan(10)
  }
})

test('every CHARTLESS entry is a discovered chart-page URL, with a reason', () => {
  const discovered = new Set(CHART_PAGES.flatMap(({ urls }) => urls.map((u) => u.url)))
  for (const [url, reason] of CHARTLESS) {
    expect(discovered.has(url), `${url} is not a discovered URL`).toBe(true)
    expect(reason.length, url).toBeGreaterThan(10)
  }
})

test('chart tokens are emitted', async ({ page }) => {
  const first = CHART_PAGES[0]?.urls[0]?.url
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

test('legend swatch OKLab matches the unit colour maths and separates near colours', async ({ page }) => {
  // #003b75 / #042f54 are chart-1 / chart-5 as rendered: the pair the floor exists for.
  await page.setContent(`
    <div style="background: #ffffff">
      <svg width="40" height="20">
        <rect id="navy" width="10" height="10" fill="#003b75" />
        <rect id="dark" x="10" width="10" height="10" fill="#042f54" />
        <rect id="tint" x="20" width="10" height="10" fill="#003b75" fill-opacity="0.6" />
      </svg>
    </div>`)
  const [navy] = await paintSwatches(page.locator('#navy'))
  const [dark] = await paintSwatches(page.locator('#dark'))
  const [tint] = await paintSwatches(page.locator('#tint'))
  const expected = srgbToOklab(hexToRgb('#003b75'))
  navy?.fillLab?.forEach((v, i) => expect(v).toBeCloseTo(expected[i] as number, 3))
  expect(deltaE(navy?.fillLab ?? [], dark?.fillLab ?? [])).toBeLessThan(MIN_DELTA_E)
  expect(deltaE(navy?.fillLab ?? [], tint?.fillLab ?? [])).toBeGreaterThanOrEqual(MIN_DELTA_E)
  expect(navy?.strokeLab).toBeNull()
})

test('tooltip row checks read ChartTooltipContent slots and compare whole rows', async ({ page }) => {
  const item = (name: string, value: string) =>
    `<div data-slot="chart-tooltip-item"><div style="display:grid"><span data-slot="chart-tooltip-name">${name}</span></div><span data-slot="chart-tooltip-value">${value}</span></div>`
  const tip = async (html: string) => {
    await page.setContent(`<div class="recharts-tooltip-wrapper">${html}</div>`)
    return tooltipProblems(page.locator('.recharts-tooltip-wrapper'))
  }
  // Name and value on separate lines: the raw key is still caught.
  expect(await tip(item('revenue', '$1.2M') + item('Deals', '12'))).toEqual([
    'row is named by a raw dataKey "revenue"',
  ])
  expect(await tip(item('Revenue', '1234567'))).toEqual(['row "Revenue: 1234567" shows a raw number'])
  // Two series sharing a value are not duplicate rows.
  expect(await tip(item('Deals', '12') + item('Leads', '12'))).toEqual([])
  expect((await tip(item('Deals', '12') + item('Deals', '12'))).join(' ')).toMatch(/duplicate rows/)
  // Formatter rows are one "Name: value" line.
  const formatted = (line: string) => `<div data-slot="chart-tooltip-item"><span>${line}</span></div>`
  expect(await tip(formatted('Revenue: $1M') + formatted('Bronze: 59.2%'))).toEqual([])
  expect(await tip(formatted('revenue: $1M'))).toEqual(['row is named by a raw dataKey "revenue"'])
  expect(await tip(formatted('Revenue: 1234567 (12%)'))).toEqual([
    'row "Revenue: 1234567 (12%)" shows a raw number',
  ])
  // Formatter rows without a colon: "{name} {value}", or name and value in spans inside
  // the formatter's wrapper span exactly as JSX emits them (no whitespace between).
  expect(await tip(formatted('<span><span>Revenue</span><span>1234567</span></span>'))).toEqual([
    'row "Revenue 1234567" shows a raw number',
  ])
  expect(await tip(formatted('<span>Revenue</span><span>1234567</span>'))).toEqual([
    'row "Revenue 1234567" shows a raw number',
  ])
  expect(await tip(formatted('revenue $1.2M'))).toEqual(['row is named by a raw dataKey "revenue"'])
  expect(await tip(formatted('Total Revenue $1.2M') + formatted('Total Cost $0.4M'))).toEqual([])
  // Content without slots: whole lines.
  expect(await tip('<p>Organic Search</p><p>Leads: 1,234</p><p>Share: 25.0%</p>')).toEqual([])
  expect((await tip('<p>Organic</p><p>leads: 12</p>')).join(' ')).toMatch(/raw dataKey/)
  expect(await tip('<p>Organic</p><p>Leads 1234567</p>')).toEqual([
    'row "Leads 1234567" shows a raw number',
  ])
  // Inline spans in one block are one line, read as separate words.
  expect(await tip('<p>Organic</p><p><span>Leads</span><span>1234567</span></p>')).toEqual([
    'row "Leads 1234567" shows a raw number',
  ])
})
