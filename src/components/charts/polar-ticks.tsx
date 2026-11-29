import { Fragment, type ReactElement } from 'react'
import { chartCssVars } from '@/lib/charts'

/**
 * Tick renderers for Recharts polar axes (PolarAngleAxis / PolarRadiusAxis `tick`).
 * Recharts' default angle tick draws a label on one line, so a long spoke label runs past
 * the SVG edge; PolarWordTick stacks it one word per line, growing away from the radar.
 * Both renderers paint their own text with the axis text token, never the axis stroke.
 */

/** Chart tick text size: the 12px floor (`text-xs`). */
export const POLAR_TICK_FONT_PX = 12
/** Line advance between a label's words, in em (14.4px at 12px). */
export const POLAR_WORD_LINE_EM = 1.2
/** Cap height of the chart font, in em (Recharts' own Text uses 0.71em). */
const CAP_EM = 0.71
const EPS = 1e-6

/** Which way a spoke label grows from its anchor. */
export type PolarWordStack = 'up' | 'down' | 'centre'

/**
 * `angle` is the spoke's Recharts tick coordinate: degrees counter-clockwise from 3 o'clock.
 * A label above the centre grows upward and ends at its anchor, one below it starts at the
 * anchor, and a side label (3 or 9 o'clock) is centred on it.
 */
export function polarWordStack(angle: number): PolarWordStack {
  const sin = Math.sin((angle * Math.PI) / 180)
  if (sin > EPS) return 'up'
  if (sin < -EPS) return 'down'
  return 'centre'
}

const em = (value: number) => `${Math.round(value * 1000) / 1000}em`

/** The first line's baseline offset from the anchor, in em (negative is up). */
function firstBaselineEm(lines: number, stack: PolarWordStack): number {
  const span = (lines - 1) * POLAR_WORD_LINE_EM
  return stack === 'up' ? -span : stack === 'down' ? CAP_EM : CAP_EM / 2 - span / 2
}

/** Each line's `dy`: the first relative to the anchor's y, the rest one line below it. */
export function polarWordDy(lines: number, stack: PolarWordStack): string[] {
  const first = firstBaselineEm(lines, stack)
  return Array.from({ length: lines }, (_, i) => em(i === 0 ? first : POLAR_WORD_LINE_EM))
}

/** Font box of one line, in px: how far glyphs reach above and below the baseline. */
export interface PolarFontBox {
  ascent: number
  descent: number
}

/**
 * How far (px) a PolarWordTick label of `lines` lines reaches above and below its anchor,
 * from the same baselines polarWordDy places: the first line's ascent to the last line's
 * descent. Negative `above` means the label starts below the anchor.
 */
export function polarWordBlock(
  lines: number,
  stack: PolarWordStack,
  font: PolarFontBox,
  fontPx: number = POLAR_TICK_FONT_PX
): { above: number; below: number } {
  if (lines < 1) return { above: 0, below: 0 }
  const first = firstBaselineEm(lines, stack) * fontPx
  const last = first + (lines - 1) * POLAR_WORD_LINE_EM * fontPx
  return { above: font.ascent - first, below: last + font.descent }
}

/** The words of a label with their character offsets (stable React keys). */
function wordsOf(label: string): Array<{ word: string; at: number }> {
  const out: Array<{ word: string; at: number }> = []
  for (const match of label.matchAll(/\S+/g)) out.push({ word: match[0], at: match.index })
  return out
}

interface PolarTickProps {
  x?: number | string
  y?: number | string
  textAnchor?: 'start' | 'middle' | 'end' | 'inherit'
  payload?: { value?: unknown; coordinate?: number }
  index?: number
}

/**
 * PolarAngleAxis tick: the category, one word per line, in Recharts' text-anchor.
 *
 * Each word is a `<tspan>` with its own `x` (a new text chunk per line). The space between
 * two words is a `<tspan x={x}> </tspan>` chunk of its own on the earlier line, so the
 * element's text (and accessible name) reads "Sales Efficiency", while no line's anchoring
 * changes: a space inside a word's chunk would widen it and shift a middle- or
 * end-anchored line by half or all of a space (measured in Chromium, Firefox and WebKit),
 * and a lone space chunk is narrower than either line, so it never widens the label box.
 */
export function PolarWordTick({ x, y, textAnchor, payload }: PolarTickProps): ReactElement {
  const words = wordsOf(String(payload?.value ?? ''))
  const dy = polarWordDy(words.length, polarWordStack(payload?.coordinate ?? 0))
  return (
    <text
      x={x}
      y={y}
      textAnchor={textAnchor}
      fill={chartCssVars.axis}
      fontSize={POLAR_TICK_FONT_PX}
      className="recharts-polar-angle-axis-tick-value"
    >
      {words.map(({ word, at }, i) => (
        <Fragment key={at}>
          {i > 0 && <tspan x={x}> </tspan>}
          <tspan x={x} dy={dy[i]}>
            {word}
          </tspan>
        </Fragment>
      ))}
    </text>
  )
}

/**
 * Spacing (px) between neighbouring radius-axis rings: `count` ticks evenly spread from
 * the inner radius to the outer one (Recharts' radius scale is linear over that range).
 */
export function polarRingStep(innerRadius: number, outerRadius: number, count: number): number {
  if (count < 2) return Number.POSITIVE_INFINITY
  return (outerRadius - innerRadius) / (count - 1)
}

/**
 * Whether radius label `index` of `count` is drawn. With rings at least `minStepPx`
 * apart every label shows. Closer, every other label is dropped, counted from the
 * outermost so the outermost (the domain maximum) always survives, for odd and even
 * counts alike.
 */
export function keepRadiusLabel(
  index: number,
  count: number,
  stepPx: number,
  minStepPx: number
): boolean {
  if (stepPx >= minStepPx) return true
  return (count - 1 - index) % 2 === 0
}

interface PolarRadiusTickProps extends PolarTickProps {
  format: (value: unknown) => string
  /** Ticks on the axis: the PolarRadiusAxis `tickCount`. */
  count: number
  /** Ring spacing in px, from polarRingStep(innerRadius, outerRadius, count). */
  stepPx: number
  /** Ring spacing (px) below which only every other label is drawn. */
  minStepPx: number
}

/** Gap between a radius label's end and its tick point, in em (9px at 12px). */
export const POLAR_RADIUS_LABEL_GAP_EM = 0.75

/**
 * PolarRadiusAxis tick: upright (Recharts rotates radius labels to the axis angle), its
 * font box starting at the tick point and running down, and ending
 * POLAR_RADIUS_LABEL_GAP_EM left of it. For an axis leaning right between 3 and 12
 * o'clock (the radar's 67.5°) the line then runs beside the labels, not through them:
 * over a label's 15px height it moves at most 15/tan(67.5°) = 6.2px left, inside the
 * 9px gap. Starting at the point rather than centred on it leaves the outermost label a
 * half line below the outer ring, clear of the 12 o'clock spoke label above it. When the
 * rings sit closer than `minStepPx`, every other label is dropped (see keepRadiusLabel)
 * so the stacked labels never overlap; the rings still draw.
 */
export function PolarRadiusTick({
  x,
  y,
  payload,
  index = 0,
  format,
  count,
  stepPx,
  minStepPx,
}: PolarRadiusTickProps): ReactElement | null {
  if (!keepRadiusLabel(index, count, stepPx, minStepPx)) return null
  return (
    <text
      x={x}
      y={y}
      dx={em(-POLAR_RADIUS_LABEL_GAP_EM)}
      dy="1em"
      textAnchor="end"
      fill={chartCssVars.axis}
      fontSize={POLAR_TICK_FONT_PX}
      className="recharts-polar-radius-axis-tick-value"
    >
      {format(payload?.value)}
    </text>
  )
}
