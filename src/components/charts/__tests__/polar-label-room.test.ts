// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { polarLabelRoom, spokeAngle } from '../polar-label-room'
import { polarWordBlock, polarWordStack } from '../polar-ticks'
import type { TextMetrics } from '../text-metrics'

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
const OPTS = { tickSize: 8, gap: 4 }

/**
 * Lays the radar out the way Recharts does (outerRadius 100%, centre at the plot-area
 * centre) and returns every label's box, for a chart W×H with a legend `legend` px tall
 * whose top padding is room.bottom.
 */
function layout(labels: string[], W: number, H: number, legend: number) {
  const room = polarLabelRoom(labels, spline, W, OPTS)
  const plotW = W - room.left - room.right
  const plotH = H - room.top - legend - room.bottom
  const r = Math.max(0, Math.min(plotW, plotH) / 2)
  const cx = room.left + plotW / 2
  const cy = room.top + plotH / 2
  const boxes = labels.map((label, i) => {
    const angle = spokeAngle(i, labels.length)
    const rad = (angle * Math.PI) / 180
    const ax = cx + (r + OPTS.tickSize) * Math.cos(rad)
    const ay = cy - (r + OPTS.tickSize) * Math.sin(rad)
    const words = label.split(' ')
    const w = Math.max(...words.map(spline.width))
    const c = Math.cos(rad)
    const [x0, x1] = c > 1e-6 ? [ax, ax + w] : c < -1e-6 ? [ax - w, ax] : [ax - w / 2, ax + w / 2]
    const block = polarWordBlock(words.length, polarWordStack(angle), spline)
    return { label, x0, x1, y0: ay - block.above, y1: ay + block.below }
  })
  // The legend items start below the legend's top padding.
  return { room, r, boxes, legendItemsTop: room.top + plotH + room.bottom }
}

describe('spokeAngle', () => {
  it("matches Recharts' category angles: 90° at 12 o'clock, clockwise in 45° steps", () => {
    expect(RADAR.map((_, i) => spokeAngle(i, 8))).toEqual([90, 45, 0, -45, -90, -135, -180, -225])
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

  it('fits every label inside the chart and above the legend at every width', () => {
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
    for (const labels of orders) {
      for (let W = 200; W <= 720; W += 4) {
        for (const [H, legend] of [
          [350, 82],
          [350, 21],
          [376, 61],
          [250, 42],
        ] as const) {
          const { boxes, legendItemsTop } = layout(labels, W, H, legend)
          for (const b of boxes) {
            if (b.x0 < 0 || b.x1 > W) problems.push(`${W}x${H} "${b.label}" x ${b.x0}..${b.x1}`)
            if (b.y0 < 0) problems.push(`${W}x${H} "${b.label}" top ${b.y0}`)
            if (b.y1 > legendItemsTop) problems.push(`${W}x${H} "${b.label}" meets the legend`)
          }
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('the fit check catches the shipped fixed margins with the sides swapped (seeded)', () => {
    // Fixed margins L 63 / R 52 with 'Accuracy' on the right spoke, at 320 (W 220).
    const W = 220
    const r = (W - 63 - 52) / 2
    const anchorX = 63 + r + r + 8 // cx + r + tickSize on the 3 o'clock spoke
    expect(anchorX + spline.width('Accuracy')).toBeGreaterThan(W)
  })
})
