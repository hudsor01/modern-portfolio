import { test, expect, type Locator } from '@playwright/test'
import { CHART_PAGES, CHART_SKELETON } from './_helpers/chart-pages'
import { getOnly, settlePage } from './_helpers/settle'

/**
 * Case-study chart geometry (Phase 15 review A-3..A-12): nothing clipped, nothing
 * under the 12px floor, no truncated labels, one header per card. Every request that
 * is not a GET or HEAD is aborted (file-level beforeEach, before any navigation).
 */

test.beforeEach(async ({ page }) => {
  await getOnly(page)
})

async function within(inner: Locator, outer: Locator, slack = 1) {
  const a = await inner.boundingBox()
  const b = await outer.boundingBox()
  expect(a, 'inner box').not.toBeNull()
  expect(b, 'outer box').not.toBeNull()
  if (!a || !b) return
  expect(a.x).toBeGreaterThanOrEqual(b.x - slack)
  expect(a.y).toBeGreaterThanOrEqual(b.y - slack)
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + slack)
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + b.height + slack)
}

test.describe('/projects/deal-funnel charts', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/projects/deal-funnel')
    await page.waitForLoadState('networkidle')
  })

  test('funnel text stays at or above 12px and shows Closed Won as the won stage', async ({
    page,
  }) => {
    const sizes = await page
      .locator('[data-testid="funnel-stage"] span')
      .evaluateAll((els) => els.map((e) => Number.parseFloat(getComputedStyle(e).fontSize)))
    expect(sizes.length).toBeGreaterThan(0)
    for (const s of sizes) expect(s).toBeGreaterThanOrEqual(12)
    await expect(page.getByText('Closed Won').first()).toBeVisible()
  })

  test('funnel bar widths follow the stage counts (1,140 > 470 > 90)', async ({ page }) => {
    const bars = page.locator('[data-testid="funnel-stage"] > div')
    await expect(bars).toHaveCount(3)
    const widths = await bars.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))
    const [working = 0, won = 0, lost = 0] = widths
    expect(working).toBeGreaterThan(won)
    expect(won).toBeGreaterThan(lost)
    // True proportions: Closed Won is 470/1,140 of Working. Closed Lost (90) would be
    // under 8% wide, so it sits at the CSS minimum width instead, and the caption says so.
    expect(won / working).toBeCloseTo(470 / 1140, 2)
    expect(lost).toBeGreaterThanOrEqual(working * 0.078)
    await expect(page.getByTestId('funnel-caption')).toBeVisible()
    await expect(page.getByTestId('funnel-caption')).toContainText('proportional to deal counts')
  })

  test('each chart card has exactly one header', async ({ page }) => {
    for (const name of [
      'Sales Pipeline Funnel',
      'Stage Conversion Rates',
      'Sales Velocity by Partner Tier',
    ]) {
      await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(1)
    }
  })

  test('stage-conversion axis labels are inside the chart card', async ({ page }) => {
    const chart = page.getByTestId('conversion-chart')
    await chart.scrollIntoViewIfNeeded()
    const card = chart.locator('xpath=..')
    const ticks = chart.locator('.recharts-cartesian-axis-tick-labels text')
    await expect(ticks.first()).toBeVisible()
    for (const tick of await ticks.all()) await within(tick, card)
  })
})

test.describe('/projects/revenue-kpi charts', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/projects/revenue-kpi')
    await page.waitForLoadState('networkidle')
  })

  test('top partner labels are not truncated with an ellipsis', async ({ page }) => {
    const card = page.getByRole('heading', { name: 'Top Partners by Revenue' }).locator('xpath=../../..')
    await card.scrollIntoViewIfNeeded()
    const ticks = card.locator('.recharts-cartesian-axis-tick-labels text')
    await expect(ticks.first()).toBeVisible()
    for (const text of await ticks.allTextContents()) expect(text).not.toMatch(/\.\.\.|…/)
  })

  test('top partner labels stay inside the chart and carry the full name as a title', async ({
    page,
  }) => {
    const card = page.getByRole('heading', { name: 'Top Partners by Revenue' }).locator('xpath=../../..')
    await card.scrollIntoViewIfNeeded()
    const svg = card.locator('svg.recharts-surface').first()
    const ticks = card.locator('.recharts-cartesian-axis-tick-labels text:has(title)')
    await expect(ticks.first()).toBeVisible()
    const box = await svg.boundingBox()
    expect(box, 'chart svg box').not.toBeNull()
    for (const tick of await ticks.all()) {
      const t = await tick.boundingBox()
      expect(t, 'tick box').not.toBeNull()
      if (!t || !box) continue
      expect(t.x).toBeGreaterThanOrEqual(box.x - 1)
      expect(t.x + t.width).toBeLessThanOrEqual(box.x + box.width + 1)
      expect((await tick.locator('title').textContent())?.length ?? 0).toBeGreaterThan(0)
    }
  })

  test('quarterly axis ticks are evenly strided', async ({ page }) => {
    const card = page.getByRole('heading', { name: /^Quarterly Revenue/ }).locator('xpath=../../..')
    await card.scrollIntoViewIfNeeded()
    const labels = card.locator('.recharts-cartesian-axis-tick-labels text')
    await expect(labels.first()).toBeVisible()
    // The x-axis is the lowest row of tick labels (the y-axis labels share a column).
    const boxes = await labels.evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect()
        return { x: r.x, y: Math.round(r.y) }
      })
    )
    const bottom = Math.max(...boxes.map((b) => b.y))
    const xs = boxes
      .filter((b) => b.y === bottom)
      .map((b) => b.x)
      .sort((a, b) => a - b)
    expect(xs.length).toBeGreaterThan(1)
    const gaps = xs.slice(1).map((x, i) => x - (xs[i] ?? 0))
    const first = gaps[0] ?? 0
    for (const g of gaps) expect(Math.abs(g - first)).toBeLessThan(first * 0.25)
  })

  test('donut legend sits inside its card', async ({ page }) => {
    const card = page.getByRole('heading', { name: 'Partner Revenue Contribution' }).locator('xpath=../../..')
    await card.scrollIntoViewIfNeeded()
    const legend = card.locator('.recharts-legend-wrapper')
    await expect(legend).toBeVisible()
    await within(legend, card)
  })
})

test.describe('every chart title sits in a Card (25.1)', () => {
  test('no chart title lacks a [data-slot="card"] ancestor', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'DOM structure is engine-independent')
    test.setTimeout(240_000)
    const urls = CHART_PAGES.flatMap((p) => p.urls).map((u) => u.url)
    const bare: string[] = []
    const counts = new Map<string, number>()
    for (const url of urls) {
      await page.goto(url)
      await page.waitForLoadState('networkidle')
      const titles = page.locator('[data-slot="chart-title"]')
      counts.set(url, await titles.count())
      const orphans = await titles.evaluateAll((els) =>
        els
          .filter((el) => !el.closest('[data-slot="card"]'))
          .map((el) => el.textContent?.trim() ?? '')
      )
      for (const t of orphans) bare.push(`${url}: ${t}`)
    }
    expect(bare).toEqual([])
    for (const tab of ['overview', 'pipeline', 'forecasting', 'operations']) {
      const key = `/projects/revenue-operations-center?tab=${tab}`
      const hit = [...counts.keys()].find((u) => u.endsWith(key) || u === key)
      expect(hit, `${key} is in CHART_PAGES`).toBeDefined()
      expect(counts.get(hit as string), `${key} showed chart titles`).toBeGreaterThan(0)
    }
  })
})

/**
 * Captions are ChartContainer's `caption` (`[data-slot="chart-caption"]`), the card's
 * last child below the fixed chart box: never clipped, inside the card's content box,
 * and below the plot. The plot keeps the whole box: every `.recharts-wrapper` in a
 * ChartContainer box (`[data-slot="chart-box"]`) is at least 240px tall (CHART_BOX sm
 * has a 250px floor), so a caption squeezed into the box would fail here.
 */
test.describe('chart captions sit below full-height plots (25.1)', () => {
  for (const width of [320, 390, 1024]) {
    test(`captions fit their card and plots keep the box at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'Geometry measured once, on chromium')
      test.setTimeout(300_000)
      await page.setViewportSize({ width, height: 900 })
      const problems: string[] = []
      let captions = 0
      let plots = 0
      for (const { url, charts } of CHART_PAGES.flatMap((p) => p.urls)) {
        await page.goto(url)
        await page.waitForLoadState('networkidle')
        await settlePage(page)
        await expect
          .poll(() => page.locator(CHART_SKELETON).count(), {
            message: `${url}: chart skeletons still showing`,
            timeout: 20_000,
          })
          .toBe(0)
        await expect
          .poll(() => page.locator('.recharts-wrapper').count(), {
            message: `${url}: expected ${charts} rendered charts`,
            timeout: 20_000,
          })
          .toBe(charts)
        const result = await page.evaluate(() => {
          const out = { captions: 0, plots: 0, problems: [] as string[] }
          for (const p of document.querySelectorAll<HTMLElement>('[data-slot="chart-caption"]')) {
            const text = (p.textContent ?? '').trim().slice(0, 40)
            const card = p.closest<HTMLElement>('[data-slot="card"]')
            if (!card) {
              out.problems.push(`caption outside a card: "${text}"`)
              continue
            }
            out.captions += 1
            const r = p.getBoundingClientRect()
            for (let el = p.parentElement; el; el = el.parentElement) {
              if (getComputedStyle(el).overflowY !== 'visible') {
                const bottom = el.getBoundingClientRect().bottom
                if (r.bottom > bottom + 0.5) {
                  out.problems.push(`clipped by ${el.className.slice(0, 40)}: "${text}"`)
                }
              }
              if (el === card) break
            }
            const cc = getComputedStyle(card)
            const limit =
              card.getBoundingClientRect().bottom -
              Number.parseFloat(cc.paddingBottom) -
              Number.parseFloat(cc.borderBottomWidth)
            if (r.bottom > limit + 0.5) {
              out.problems.push(`${(r.bottom - limit).toFixed(1)}px past card content box: "${text}"`)
            }
            const box = card.querySelector<HTMLElement>('[data-slot="chart-box"]')
            if (box && r.top < box.getBoundingClientRect().bottom - 0.5) {
              out.problems.push(`caption overlaps the chart box: "${text}"`)
            }
          }
          for (const box of document.querySelectorAll<HTMLElement>('[data-slot="chart-box"]')) {
            const title =
              box
                .closest('[data-slot="card"]')
                ?.querySelector('[data-slot="chart-title"]')
                ?.textContent?.trim() ?? '(untitled)'
            for (const plot of box.querySelectorAll<HTMLElement>('.recharts-wrapper')) {
              out.plots += 1
              const h = plot.getBoundingClientRect().height
              if (h < 240) out.problems.push(`plot ${h.toFixed(0)}px tall (< 240): "${title}"`)
            }
          }
          return out
        })
        captions += result.captions
        plots += result.plots
        for (const m of result.problems) problems.push(`${url}: ${m}`)
      }
      expect(problems).toEqual([])
      expect(captions, 'captions checked').toBeGreaterThanOrEqual(19)
      expect(plots, 'ChartContainer plots checked').toBeGreaterThanOrEqual(19)
    })
  }
})

/**
 * Revenue Operations Center radar (25.1): every spoke label shows in full at every width.
 * Each `.recharts-polar-angle-axis-tick` text's own textContent is one category, spaces
 * included (never re-joined from its tspans), sits inside the chart's `.recharts-wrapper` and the card's content box, and
 * overlaps no other spoke label, no radius-axis label and no legend item. Radius-axis
 * labels include 60/80/100%, stay inside the chart, overlap no other radius label or
 * legend item, and the radius axis line crosses no label.
 */
const RADAR_CATEGORIES = [
  'Sales Efficiency',
  'Lead Quality',
  'Process Automation',
  'Data Accuracy',
  'Forecast Reliability',
  'Partner Enablement',
  'Customer Success',
  'Revenue Recognition',
]

test.describe('/projects/revenue-operations-center radar labels (25.1)', () => {
  for (const width of [320, 360, 390, 768, 1024, 1440]) {
    test(`every spoke label is whole, inside the card and clear of other text at ${width}px`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'Geometry measured once, on chromium')
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/projects/revenue-operations-center')
      await page.waitForLoadState('networkidle')
      const card = page
        .getByRole('heading', { name: 'Operational Efficiency Metrics', exact: true })
        .locator('xpath=ancestor::*[@data-slot="card"][1]')
      await card.scrollIntoViewIfNeeded()
      await expect(card.locator('.recharts-polar-angle-axis-tick text')).toHaveCount(
        RADAR_CATEGORIES.length,
        { timeout: 20_000 }
      )
      await settlePage(page)
      await card.scrollIntoViewIfNeeded()

      // Each read first waits two animation frames, so consecutive reads are separated by
      // at least one rendered frame (layout, ResizeObserver callbacks and Recharts' rAF work).
      const measure = () =>
        card.evaluate(async (el) => {
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
          type Box = { left: number; top: number; right: number; bottom: number }
          const box = (e: Element): Box => {
            const r = e.getBoundingClientRect()
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
          }
          const wrapper = el.querySelector('.recharts-wrapper')
          const cs = getComputedStyle(el)
          const r = el.getBoundingClientRect()
          const content: Box = {
            left: r.left + Number.parseFloat(cs.borderLeftWidth) + Number.parseFloat(cs.paddingLeft),
            top: r.top + Number.parseFloat(cs.borderTopWidth) + Number.parseFloat(cs.paddingTop),
            right:
              r.right - Number.parseFloat(cs.borderRightWidth) - Number.parseFloat(cs.paddingRight),
            bottom:
              r.bottom -
              Number.parseFloat(cs.borderBottomWidth) -
              Number.parseFloat(cs.paddingBottom),
          }
          // The element's own text, not re-joined: it must keep the space between words.
          const labels = [...el.querySelectorAll('.recharts-polar-angle-axis-tick text')].map(
            (t) => ({
              text: t.textContent ?? '',
              box: box(t),
              fontSize: Number.parseFloat(getComputedStyle(t).fontSize),
            })
          )
          const radius = [...el.querySelectorAll('.recharts-polar-radius-axis-tick text')].map(
            (t) => ({ text: (t.textContent ?? '').trim(), box: box(t) })
          )
          const legend = [...el.querySelectorAll('.recharts-legend-item')].map((t) => ({
            text: (t.textContent ?? '').trim(),
            box: box(t),
          }))
          // The radius axis line in client coordinates, to check it strikes through no label.
          const line = el.querySelector<SVGLineElement>('.recharts-polar-radius-axis-line')
          const ctm = line?.getScreenCTM()
          const end = (x: SVGAnimatedLength, y: SVGAnimatedLength) => {
            const p = new DOMPoint(x.baseVal.value, y.baseVal.value).matrixTransform(ctm ?? undefined)
            return { x: p.x, y: p.y }
          }
          type Point = { x: number; y: number }
          const axisLine: [Point, Point] | null =
            line && ctm ? [end(line.x1, line.y1), end(line.x2, line.y2)] : null
          return {
            wrapper: wrapper ? box(wrapper) : null,
            content,
            labels,
            radius,
            legend,
            axisLine,
          }
        })

      // Recharts sizes the chart from a ResizeObserver and animates in rAF: measure until
      // SETTLED_READS consecutive reads, each a frame apart, are identical.
      const SETTLED_READS = 3
      let geometry = await measure()
      let streak = 1
      await expect
        .poll(
          async () => {
            const next = await measure()
            streak = JSON.stringify(next) === JSON.stringify(geometry) ? streak + 1 : 1
            geometry = next
            return streak
          },
          { message: `radar geometry settles over ${SETTLED_READS} frame-separated reads`, timeout: 10_000 }
        )
        .toBeGreaterThanOrEqual(SETTLED_READS)

      const { wrapper, content, labels, radius, legend, axisLine } = geometry
      expect(wrapper, 'radar .recharts-wrapper').not.toBeNull()
      expect(axisLine, 'radius axis line').not.toBeNull()
      if (!wrapper || !axisLine) return
      expect(labels.map((l) => l.text).sort()).toEqual([...RADAR_CATEGORIES].sort())
      // The drop rule keeps the outermost label and every other one inward: 60/80/100%
      // always show (70/90% only where the rings are 18px apart).
      expect(radius.map((r) => r.text)).toEqual(expect.arrayContaining(['60%', '80%', '100%']))
      expect(legend.length, 'legend items').toBe(3)

      type Box = (typeof labels)[number]['box']
      const inside = (a: Box, b: Box) =>
        a.left >= b.left - 0.5 &&
        a.top >= b.top - 0.5 &&
        a.right <= b.right + 0.5 &&
        a.bottom <= b.bottom + 0.5
      const overlaps = (a: Box, b: Box) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5

      // Liang-Barsky: does the segment enter the box (shrunk by 0.5px)?
      const crosses = ([a, b]: NonNullable<typeof axisLine>, r: Box) => {
        const [x0, x1, y0, y1] = [r.left + 0.5, r.right - 0.5, r.top + 0.5, r.bottom - 0.5]
        const dx = b.x - a.x
        const dy = b.y - a.y
        let t0 = 0
        let t1 = 1
        for (const [p, q] of [
          [-dx, a.x - x0],
          [dx, x1 - a.x],
          [-dy, a.y - y0],
          [dy, y1 - a.y],
        ] as const) {
          if (p === 0) {
            if (q < 0) return false
            continue
          }
          const t = q / p
          if (p < 0) t0 = Math.max(t0, t)
          else t1 = Math.min(t1, t)
          if (t0 > t1) return false
        }
        return true
      }

      const problems: string[] = []
      for (const item of [...labels, ...radius]) {
        if (crosses(axisLine, item.box)) problems.push(`the radius axis line crosses "${item.text}"`)
      }
      for (const [i, label] of labels.entries()) {
        if (label.fontSize < 12) problems.push(`"${label.text}" is ${label.fontSize}px`)
        if (!inside(label.box, wrapper)) problems.push(`"${label.text}" runs outside the chart`)
        if (!inside(label.box, content)) problems.push(`"${label.text}" runs outside the card`)
        for (const other of labels.slice(i + 1)) {
          if (overlaps(label.box, other.box)) problems.push(`"${label.text}" overlaps "${other.text}"`)
        }
        for (const other of [...radius, ...legend]) {
          if (overlaps(label.box, other.box)) problems.push(`"${label.text}" overlaps "${other.text}"`)
        }
      }
      for (const [i, tick] of radius.entries()) {
        if (!inside(tick.box, wrapper)) problems.push(`radius "${tick.text}" runs outside the chart`)
        for (const other of legend) {
          if (overlaps(tick.box, other.box)) problems.push(`radius "${tick.text}" overlaps "${other.text}"`)
        }
        for (const other of radius.slice(i + 1)) {
          if (overlaps(tick.box, other.box)) problems.push(`radius "${tick.text}" overlaps "${other.text}"`)
        }
      }
      expect(problems).toEqual([])
    })
  }
})

/**
 * Revenue Operations Center radar first paint (25.1). The chart is centred on its plot
 * area in a second pass (Recharts centres a polar chart on the whole box), under margins
 * derived from its labels. Every frame from page load is sampled in requestAnimationFrame:
 * no frame may paint the radar (its polar grid) off its final centre or diameter.
 */
interface RadarFrame {
  t: number
  visible: boolean
  cx: number
  cy: number
  d: number
}

test.describe('/projects/revenue-operations-center radar first paint (25.1)', () => {
  for (const width of [320, 1024]) {
    test(`no frame paints the radar off its final centre at ${width}px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'Frame timing sampled once, on chromium')
      // Tall enough that the radar card is on screen, so its frames really paint.
      await page.setViewportSize({ width, height: 2400 })
      await page.addInitScript(() => {
        const frames: RadarFrame[] = []
        ;(window as unknown as { __radarFrames: RadarFrame[] }).__radarFrames = frames
        const t0 = performance.now()
        const sample = () => {
          const card = [...document.querySelectorAll('[data-slot="card"]')].find((c) =>
            c.querySelector('[data-slot="chart-title"]')?.textContent?.includes(
              'Operational Efficiency Metrics'
            )
          )
          const wrapper = card?.querySelector('.recharts-wrapper')
          const grid = card?.querySelector('.recharts-polar-grid')
          if (card && wrapper && grid) {
            let visible = true
            for (let el: Element | null = wrapper; el && el !== card; el = el.parentElement) {
              const cs = getComputedStyle(el)
              if (cs.visibility === 'hidden' || cs.opacity === '0' || cs.display === 'none')
                visible = false
            }
            const w = wrapper.getBoundingClientRect()
            const g = grid.getBoundingClientRect()
            frames.push({
              t: performance.now() - t0,
              visible,
              cx: g.x + g.width / 2 - w.x,
              cy: g.y + g.height / 2 - w.y,
              d: g.width,
            })
          }
          // 240 frames with the chart (about 4s at 60Hz) spans its layout passes and the
          // Radar draw-in animation.
          if (frames.length < 240) requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
      await page.goto('/projects/revenue-operations-center')
      const read = () =>
        page.evaluate(() => (window as unknown as { __radarFrames: RadarFrame[] }).__radarFrames)
      await expect
        .poll(async () => (await read()).length, { message: 'radar frames sampled', timeout: 30_000 })
        .toBeGreaterThanOrEqual(240)
      const frames = await read()
      const final = frames.at(-1) as RadarFrame
      const visible = frames.filter((f) => f.visible)
      expect(visible.length, 'frames with the radar shown').toBeGreaterThan(0)
      expect(final.visible, 'radar shown at the end').toBe(true)
      const off = visible
        .filter(
          (f) =>
            Math.abs(f.cx - final.cx) > 0.5 ||
            Math.abs(f.cy - final.cy) > 0.5 ||
            Math.abs(f.d - final.d) > 0.5
        )
        .map((f) => `${f.t.toFixed(0)}ms: centre ${f.cx.toFixed(1)},${f.cy.toFixed(1)} d ${f.d.toFixed(1)}`)
      expect(off, `final centre ${final.cx.toFixed(1)},${final.cy.toFixed(1)} d ${final.d.toFixed(1)}`).toEqual([])
    })
  }
})
