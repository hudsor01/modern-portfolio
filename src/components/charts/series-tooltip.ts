import type { ReactNode } from 'react'

/**
 * Shared Recharts Tooltip `formatter` for the project charts. Its own module rather than
 * src/lib/charts.ts, which some routes load at first paint (deal-funnel, lead-attribution):
 * only the lazily loaded chart chunks that use it pay for it.
 */

/** One series' tooltip row: how its value reads, and the label it reads under. */
type SeriesTooltipRow = readonly [format: (value: number) => ReactNode, label: string]

/**
 * A range Area's tooltip row. The Area's dataKey is a function returning [low, high];
 * the row reads `low – high` (each end through `format`) under `label`, or `missing`
 * when the value is not a pair of numbers.
 */
interface RangeTooltipRow {
  dataKey: unknown
  format: (value: number) => string
  label: string
  missing: string
}

/**
 * A Tooltip `formatter` for series looked up by dataKey: a listed series renders
 * `format(value)` under its label (the value read as a number, missing -> 0); the
 * optional range Area (matched by its dataKey function) reads as `low – high`; any other
 * entry keeps its numeric value and series name. Rows and labels stay in the chart file
 * that passes them.
 */
export function seriesTooltipFormatter(
  rows: Readonly<Record<string, SeriesTooltipRow>>,
  range?: RangeTooltipRow
) {
  return (value: unknown, name: unknown, item?: { dataKey?: unknown }): [ReactNode, string] => {
    if (range && item?.dataKey === range.dataKey) {
      const [low, high] = Array.isArray(value) ? value : []
      return [
        typeof low === 'number' && typeof high === 'number'
          ? `${range.format(low)} – ${range.format(high)}`
          : range.missing,
        range.label,
      ]
    }
    const safeValue = Number(value ?? 0)
    const key = String(item?.dataKey ?? '')
    const row = Object.hasOwn(rows, key) ? rows[key] : undefined
    return row ? [row[0](safeValue), row[1]] : [safeValue, String(name ?? '')]
  }
}
