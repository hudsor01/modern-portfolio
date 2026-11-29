// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  FULL_CIRCLE_FROM_TOP,
  type PolarLayout,
  polarLabelRoom,
  polarPlot,
  spokeAngle,
} from '../polar-label-room'
import { polarWordBlock, polarWordStack } from '../polar-ticks'
import { estimatedTextMetrics, type TextMetrics } from '../text-metrics'

/** 12px Spline Sans, measured with canvas measureText in Chromium (widths in px). */
const SPLINE: Record<string, number> = {
  Sales: 29.43,
  Efficiency: 54.49,
  Lead: 26.27,
  Quality: 39.23,
  Process: 43.54,
  Automation: 64.42,
  Data: 25.67,
  Accuracy: 50.9,
  Forecast: 47.83,
  Reliability: 53.69,
  Partner: 40.93,
  Enablement: 65.8,
  Customer: 54.2,
  Success: 45.4,
  Revenue: 47.06,
  Recognition: 65.69,
}
const spline: TextMetrics = {
  width: (w) => {
    const px = SPLINE[w]
    if (px === undefined) throw new Error(`no measured width for "${w}"`)
    return px
  },
  ascent: 12,
  descent: 3,
}

/** The radar's order (clockwise from 12): Lead Quality at 3 o'clock, Data Accuracy at 9. */
const RADAR = [
  'Sales Efficiency',
  'Customer Success',
  'Lead Quality',
  'Forecast Reliability',
  'Process Automation',
  'Partner Enablement',
  'Data Accuracy',
  'Revenue Recognition',
]
const OPTS = { tickSize: 8, gap: 4, layout: FULL_CIRCLE_FROM_TOP }

/**
 * Lays the radar out the way the chart does (polarPlot: centre at the plot-area centre)
 * in a W×H chart and returns every label's box.
 */
function layout(labels: string[], W: number, H: number, polar: PolarLayout = FULL_CIRCLE_FROM_TOP) {
  return layoutWith(spline, labels, W, H, polar)
}

function layoutWith(
  metrics: TextMetrics,
  labels: string[],
  W: number,
  H: number,
  polar: PolarLayout = FULL_CIRCLE_FROM_TOP
) {
  const room = polarLabelRoom(labels, metrics, W, { ...OPTS, layout: polar })
  const plot = polarPlot(W, H, room, polar)
  if (!plot) return { room, plot, boxes: [] }
  const boxes = labels.map((label, i) => {
    const angle = spokeAngle(i, labels.length, polar)
    const rad = (angle * Math.PI) / 180
    const ax = plot.cx + (plot.outerRadius + OPTS.tickSize) * Math.cos(rad)
    const ay = plot.cy - (plot.outerRadius + OPTS.tickSize) * Math.sin(rad)
    const words = label.split(' ')
    const w = Math.max(...words.map(metrics.width))
    const c = Math.cos(rad)
    const [x0, x1] = c > 1e-6 ? [ax, ax + w] : c < -1e-6 ? [ax - w, ax] : [ax - w / 2, ax + w / 2]
    const block = polarWordBlock(words.length, polarWordStack(angle), metrics)
    return { label, x0, x1, y0: ay - block.above, y1: ay + block.below }
  })
  return { room, plot, boxes }
}

describe('spokeAngle', () => {
  it("matches Recharts' category angles: 90° at 12 o'clock, clockwise in 45° steps", () => {
    expect(RADAR.map((_, i) => spokeAngle(i, 8, FULL_CIRCLE_FROM_TOP))).toEqual([
      90, 45, 0, -45, -90, -135, -180, -225,
    ])
  })

  it('follows the layout’s startAngle and direction', () => {
    const fromThree = { ...FULL_CIRCLE_FROM_TOP, startAngle: 0, endAngle: 360 }
    expect([0, 1, 2].map((i) => spokeAngle(i, 8, fromThree))).toEqual([0, 45, 90])
  })

  it('refuses a partial circle, whose spokes Recharts spreads differently', () => {
    expect(() => spokeAngle(0, 8, { ...FULL_CIRCLE_FROM_TOP, endAngle: -90 })).toThrow(
      /full circles/
    )
  })
})

describe('polarPlot', () => {
  const room = { top: 39, right: 52, bottom: 38, left: 63 }

  it('centres the radar on the plot area, not the chart box', () => {
    expect(polarPlot(220, 287, room, FULL_CIRCLE_FROM_TOP)).toEqual({
      cx: 63 + 105 / 2,
      cy: 39 + 210 / 2,
      innerRadius: 0,
      outerRadius: 105 / 2,
    })
  })

  it('scales the radii by the layout’s fractions', () => {
    const plot = polarPlot(220, 287, room, {
      ...FULL_CIRCLE_FROM_TOP,
      innerRadius: 0.2,
      outerRadius: 0.8,
    })
    expect(plot?.outerRadius).toBeCloseTo(0.8 * 52.5, 9)
    expect(plot?.innerRadius).toBeCloseTo(0.2 * 0.8 * 52.5, 9)
  })

  it('draws nothing when the margins leave no plot area', () => {
    expect(polarPlot(115, 287, room, FULL_CIRCLE_FROM_TOP)).toBeNull()
    expect(polarPlot(220, 77, room, FULL_CIRCLE_FROM_TOP)).toBeNull()
  })
})

describe('polarLabelRoom', () => {
  it('sizes the sides from the 3 and 9 o’clock labels’ longest words', () => {
    const room = polarLabelRoom(RADAR, spline, 220, OPTS)
    // 9 o'clock is Data Accuracy ('Accuracy' 50.9px), 3 o'clock Lead Quality ('Quality').
    expect(room.left).toBe(Math.ceil(4 + 8 + 50.9))
    expect(room.right).toBe(Math.ceil(4 + 8 + 39.23))
    // Two lines stacked up from the 12 o'clock anchor (14.4px line + 12px ascent), and
    // down from the 6 o'clock one (0.71em cap + 14.4px line + 3px descent).
    expect(room.top).toBe(Math.ceil(4 + 8 + 14.4 + 12))
    expect(room.bottom).toBe(Math.ceil(4 + 8 + 0.71 * 12 + 14.4 + 3))
  })

  it('follows the data: swapping Lead Quality and Data Accuracy moves the room with them', () => {
    const swapped = [...RADAR]
    swapped[2] = 'Data Accuracy'
    swapped[6] = 'Lead Quality'
    const a = polarLabelRoom(RADAR, spline, 220, OPTS)
    const b = polarLabelRoom(swapped, spline, 220, OPTS)
    // 'Accuracy' now needs its 63px on the right; the fixed 52px the radar shipped with
    // would clip it.
    expect(b.right).toBe(a.left)
    expect(b.right).toBeGreaterThan(52)
    // The left keeps at least 'Quality's room, and more where the long 7:30 and 10:30
    // labels (Partner Enablement, Revenue Recognition) need it at this width.
    expect(b.left).toBeGreaterThanOrEqual(a.right)
  })

  it('grows a side for a long diagonal label when the chart is narrow', () => {
    const long = [...RADAR]
    long[1] = 'Customer Satisfactionometry'
    const width = (w: string) => (w === 'Satisfactionometry' ? 110 : spline.width(w))
    const room = polarLabelRoom(long, { ...spline, width }, 220, OPTS)
    expect(room.right).toBeGreaterThan(Math.ceil(4 + 8 + 39.23))
  })

  it('grows the top for a three-word label at 12 o’clock', () => {
    const three = ['Net Revenue Retention', ...RADAR.slice(1)]
    const width = (w: string) => ({ Net: 22, Retention: 55 })[w] ?? spline.width(w)
    const room = polarLabelRoom(three, { ...spline, width }, 220, OPTS)
    expect(room.top).toBe(Math.ceil(4 + 8 + 2 * 14.4 + 12))
  })

  it('fits every label inside the chart at every width, for both orders and layouts', () => {
    const problems: string[] = []
    const orders = [
      RADAR,
      // The original order (Process Automation at 3, Customer Success at 9) still fits.
      [
        'Sales Efficiency',
        'Lead Quality',
        'Process Automation',
        'Data Accuracy',
        'Forecast Reliability',
        'Partner Enablement',
        'Customer Success',
        'Revenue Recognition',
      ],
    ]
    const layouts: PolarLayout[] = [
      FULL_CIRCLE_FROM_TOP,
      { ...FULL_CIRCLE_FROM_TOP, outerRadius: 0.8 },
      { ...FULL_CIRCLE_FROM_TOP, startAngle: 22.5, endAngle: -337.5 },
    ]
    let drawn = 0
    for (const polar of layouts) {
      for (const labels of orders) {
        for (let W = 200; W <= 720; W += 4) {
          // Plot-box heights: the chart box less a one- or two-row legend, and a short box.
          for (const H of [287, 308, 329, 355, 208]) {
            const { boxes } = layout(labels, W, H, polar)
            if (boxes.length) drawn += 1
            for (const b of boxes) {
              if (b.x0 < 0 || b.x1 > W) problems.push(`${W}x${H} "${b.label}" x ${b.x0}..${b.x1}`)
              if (b.y0 < 0 || b.y1 > H) problems.push(`${W}x${H} "${b.label}" y ${b.y0}..${b.y1}`)
            }
          }
        }
      }
    }
    expect(problems).toEqual([])
    expect(drawn).toBeGreaterThan(2000)
  })

  it('a smaller outer radius needs no more side room, and a rotated layout moves it', () => {
    const full = polarLabelRoom(RADAR, spline, 220, OPTS)
    const small = polarLabelRoom(RADAR, spline, 220, {
      ...OPTS,
      layout: { ...FULL_CIRCLE_FROM_TOP, outerRadius: 0.8 },
    })
    expect(small.left).toBeLessThanOrEqual(full.left)
    expect(small.right).toBeLessThanOrEqual(full.right)
    // From 3 o'clock, counter-clockwise: Sales Efficiency (54.49px) is the right label.
    const rotated = polarLabelRoom(RADAR, spline, 220, {
      ...OPTS,
      layout: { ...FULL_CIRCLE_FROM_TOP, startAngle: 0, endAngle: 360 },
    })
    expect(rotated.right).toBe(Math.ceil(4 + 8 + 54.49))
  })

  it('the fit check catches the shipped fixed margins with the sides swapped (seeded)', () => {
    // Fixed margins L 63 / R 52 with 'Accuracy' on the right spoke, at 320 (W 220).
    const W = 220
    const r = (W - 63 - 52) / 2
    const anchorX = 63 + r + r + 8 // cx + r + tickSize on the 3 o'clock spoke
    expect(anchorX + spline.width('Accuracy')).toBeGreaterThan(W)
  })

  it('with no canvas (the estimate), the radar still has a plot at 320 and 390', () => {
    const est = estimatedTextMetrics(12)
    // The estimate never under-measures a radar word.
    for (const [word, px] of Object.entries(SPLINE))
      expect(est.width(word), word).toBeGreaterThan(px)
    // Plot boxes at a 320 and a 390 viewport: 220 and 290 wide, 308 tall.
    for (const W of [220, 290]) {
      const room = polarLabelRoom(RADAR, est, W, OPTS)
      const plot = polarPlot(W, 308, room, FULL_CIRCLE_FROM_TOP)
      expect(plot, `plot at ${W}`).not.toBeNull()
      expect((plot?.outerRadius ?? 0) * 2, `diameter at ${W}`).toBeGreaterThanOrEqual(
        W === 220 ? 50 : 100
      )
      // And its labels fit the chart, as with measured metrics.
      const { boxes } = layoutWith(est, RADAR, W, 308)
      for (const b of boxes) {
        expect(b.x0 >= 0 && b.x1 <= W && b.y0 >= 0 && b.y1 <= 308, `${W} ${b.label}`).toBe(true)
      }
    }
  })
})
