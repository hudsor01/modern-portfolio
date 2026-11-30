import { polarWordBlock, polarWordStack } from './polar-ticks'
import type { TextMetrics } from './text-metrics'

/**
 * Room a full-circle radar needs around its plot area so every PolarWordTick spoke label
 * fits inside the chart, derived from the labels themselves (their order, words and
 * measured widths), so reordering or renaming a category can never clip it.
 *
 * Geometry (Recharts 3, centre at the plot-area centre, see polarPlot): spoke i of n sits
 * at angle θ = startAngle + (endAngle - startAngle)·i/n (counter-clockwise from 3
 * o'clock); its label is anchored `tickSize` past the outer ring, text-anchor
 * start/end/middle by the sign of cos θ, and stacks per polarWordStack. With chart width
 * W and margins L/R, r_w = (W - L - R) / 2 and the outer radius is at most f·r_w (f the
 * outerRadius fraction), so a label on the right fits when
 *   R >= gap + width + tickSize·cos θ - r_w·(1 - f·cos θ)
 * (mirrored for L). That bound holds whether the radar is width- or height-limited, and
 * is exact on the 3 and 9 o'clock spokes when f is 1. L and R appear on both sides, so
 * they are solved by fixed-point iteration (each step only grows them). Vertically, the
 * radius is taken as 0, which is exact on the 12 and 6 o'clock spokes and generous
 * elsewhere.
 *
 * Narrowest chart: when W is no wider than L + R the plot has no width; polarPlot then
 * returns null and nothing is drawn (the radar's labels need a chart about 115px wide,
 * a viewport under about 215px).
 */

/** The radar's polar layout: one source for the chart's props and its label room. */
export interface PolarLayout {
  /** Degrees, counter-clockwise from 3 o'clock (Recharts' RadarChart startAngle). */
  startAngle: number
  /** Degrees; must be startAngle ± 360 (a full circle). */
  endAngle: number
  /** Inner radius as a fraction of the outer radius. */
  innerRadius: number
  /** Outer radius as a fraction (0, 1] of the largest radius the plot area allows. */
  outerRadius: number
}

/** Recharts' RadarChart defaults: a full circle from 12 o'clock, clockwise. */
export const FULL_CIRCLE_FROM_TOP: PolarLayout = {
  startAngle: 90,
  endAngle: -270,
  innerRadius: 0,
  outerRadius: 1,
}

export interface PolarLabelRoomOptions {
  /** PolarAngleAxis tickSize: the anchor's distance past the outer ring. */
  tickSize: number
  /** Clear space between a label and the chart edge. */
  gap: number
  /** The chart's polar layout (the same object its RadarChart props come from). */
  layout: PolarLayout
  /** Label font size in px (PolarWordTick's). */
  fontPx?: number
}

/** Margins (px) for the chart. */
export interface PolarLabelRoom {
  top: number
  right: number
  bottom: number
  left: number
}

/**
 * Recharts' angle for category spoke `index` of `count` on a full circle: evenly spread
 * from startAngle, the last spoke one step short of endAngle.
 */
export function spokeAngle(index: number, count: number, layout: PolarLayout): number {
  if (Math.abs(Math.abs(layout.endAngle - layout.startAngle) - 360) > 1e-9) {
    throw new Error(
      `spokeAngle: only full circles are supported (startAngle ${layout.startAngle}, endAngle ${layout.endAngle})`
    )
  }
  return layout.startAngle + ((layout.endAngle - layout.startAngle) * index) / count
}

/** Where the radar sits in a `width` × `height` chart with margins `room`. */
export interface PolarPlot {
  cx: number
  cy: number
  innerRadius: number
  outerRadius: number
}

/**
 * The radar's centre and radii, computed from the chart size and margins alone: the
 * centre of the plot area (Recharts would centre on the whole box), outerRadius the
 * layout's fraction of the plot's half-extent. Null when the plot area has no size.
 */
export function polarPlot(
  width: number,
  height: number,
  room: PolarLabelRoom,
  layout: PolarLayout
): PolarPlot | null {
  const plotW = width - room.left - room.right
  const plotH = height - room.top - room.bottom
  if (plotW <= 0 || plotH <= 0) return null
  const outerRadius = (layout.outerRadius * Math.min(plotW, plotH)) / 2
  return {
    cx: room.left + plotW / 2,
    cy: room.top + plotH / 2,
    innerRadius: layout.innerRadius * outerRadius,
    outerRadius,
  }
}

const EPS = 1e-6

interface LabelExtent {
  cos: number
  sin: number
  /** Reach past the anchor, px. */
  left: number
  right: number
  above: number
  below: number
}

function labelExtents(
  labels: readonly string[],
  metrics: TextMetrics,
  layout: PolarLayout,
  fontPx: number | undefined
): LabelExtent[] {
  return labels.map((label, i) => {
    const angle = spokeAngle(i, labels.length, layout)
    const rad = (angle * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const words = label.split(/\s+/).filter(Boolean)
    const width = Math.max(0, ...words.map((w) => metrics.width(w)))
    const block = polarWordBlock(words.length, polarWordStack(angle), metrics, fontPx)
    const anchor = cos > EPS ? 'start' : cos < -EPS ? 'end' : 'middle'
    return {
      cos,
      sin,
      left: anchor === 'start' ? 0 : anchor === 'end' ? width : width / 2,
      right: anchor === 'start' ? width : anchor === 'end' ? 0 : width / 2,
      above: block.above,
      below: block.below,
    }
  })
}

export function polarLabelRoom(
  labels: readonly string[],
  metrics: TextMetrics,
  chartWidth: number,
  { tickSize, gap, layout, fontPx }: PolarLabelRoomOptions
): PolarLabelRoom {
  const items = labelExtents(labels, metrics, layout, fontPx)
  const f = layout.outerRadius
  const max = (values: number[]) => Math.max(0, ...values)

  const top = max(items.map((l) => gap + l.above + tickSize * l.sin))
  const bottom = max(items.map((l) => gap + l.below - tickSize * l.sin))

  let left = 0
  let right = 0
  for (let step = 0; step < 100; step += 1) {
    const rw = Math.max(0, (chartWidth - left - right) / 2)
    const nextRight = max(items.map((l) => gap + l.right + tickSize * l.cos - rw * (1 - f * l.cos)))
    const nextLeft = max(items.map((l) => gap + l.left - tickSize * l.cos - rw * (1 + f * l.cos)))
    const settled = Math.abs(nextRight - right) < 0.01 && Math.abs(nextLeft - left) < 0.01
    right = nextRight
    left = nextLeft
    if (settled) break
  }

  return {
    top: Math.ceil(top),
    right: Math.ceil(right),
    bottom: Math.ceil(bottom),
    left: Math.ceil(left),
  }
}
