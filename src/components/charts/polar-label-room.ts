import { polarWordBlock, polarWordStack } from './polar-ticks'
import type { TextMetrics } from './text-metrics'

/**
 * Room a full-circle radar needs around its plot area so every PolarWordTick spoke label
 * fits inside the chart, derived from the labels themselves (their order, words and
 * measured widths), so reordering or renaming a category can never clip it.
 *
 * Geometry (Recharts 3, outerRadius 100%, centre at the plot-area centre): spoke i of n
 * sits at angle θ = 90 - 360i/n (counter-clockwise from 3 o'clock); its label is anchored
 * `tickSize` past the outer ring, text-anchor start/end/middle by the sign of cos θ, and
 * stacks per polarWordStack. With chart width W and margins L/R, the radius is at most
 * r_w = (W - L - R) / 2, so a label on the right fits when
 *   R >= gap + width + tickSize·cos θ - r_w·(1 - cos θ)
 * (mirrored for L). That bound holds whether the radar is width- or height-limited, and
 * is exact on the 3 and 9 o'clock spokes. L and R appear on both sides, so they are
 * solved by fixed-point iteration (each step only grows them). Vertically, the radius is
 * taken as 0, which is exact on the 12 and 6 o'clock spokes and generous elsewhere.
 */

export interface PolarLabelRoomOptions {
  /** PolarAngleAxis tickSize: the anchor's distance past the outer ring. */
  tickSize: number
  /** Clear space between a label and the chart edge (or the legend, below). */
  gap: number
  /** Label font size in px (PolarWordTick's). */
  fontPx?: number
}

/** Margins (px) for the chart: `bottom` is the room above the legend. */
export interface PolarLabelRoom {
  top: number
  right: number
  bottom: number
  left: number
}

/** Recharts' angle for category spoke `index` of `count` (startAngle 90, endAngle -270). */
export function spokeAngle(index: number, count: number): number {
  return 90 - (360 * index) / count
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
  fontPx: number | undefined
): LabelExtent[] {
  return labels.map((label, i) => {
    const angle = spokeAngle(i, labels.length)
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
  { tickSize, gap, fontPx }: PolarLabelRoomOptions
): PolarLabelRoom {
  const items = labelExtents(labels, metrics, fontPx)
  const max = (values: number[]) => Math.max(0, ...values)

  const top = max(items.map((l) => gap + l.above + tickSize * l.sin))
  const bottom = max(items.map((l) => gap + l.below - tickSize * l.sin))

  let left = 0
  let right = 0
  for (let step = 0; step < 100; step += 1) {
    const rw = Math.max(0, (chartWidth - left - right) / 2)
    const nextRight = max(items.map((l) => gap + l.right + tickSize * l.cos - rw * (1 - l.cos)))
    const nextLeft = max(items.map((l) => gap + l.left - tickSize * l.cos - rw * (1 + l.cos)))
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
