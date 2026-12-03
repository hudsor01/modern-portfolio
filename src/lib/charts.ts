/**
 * Comprehensive Chart System
 * Consolidates chart colors, themes, styles, and value formatters.
 *
 * Chart colours are `var(--color-*)` tokens from globals.css. Recharts passes colour
 * strings straight into SVG presentation attributes and inline styles, and both
 * resolve `var()` in every engine. Surfaces that cannot resolve CSS variables
 * (OG image, email, theme-color) use `src/lib/palette.ts`.
 */

import { CHART_FORMAT_TYPES } from '@/types/chart'
import type { ChartFormatType } from '@/types/chart'
import { formatCurrency, formatPercentage, formatCompactNumber } from '@/lib/data-formatters'

// Chart color palette using CSS custom properties (token-only: no hex, no rgb)
//
// Several keys are aliases that resolve to ONE colour in globals.css, so picking two
// different key names does not give two different colours:
//   primary = neutral = chart1 = revenue                     (navy, oklch 0.35 0.12 250)
//   success = positive = secondary = chart2 = transactions   (green, oklch 0.45 0.10 145)
//   warning = copper = chart3 = commissions                  (copper, oklch 0.55 0.12 55)
//   chart4 = cac (slate), destructive = negative (red)
// --color-chart-5 (dark navy) is deliberately not a key: it is too close to chart-1 to
// tell apart in one chart, so it stays in globals.css and palette.ts (palette parity)
// only. Categorical series, slices and bars in one chart use chart1..chart4, then tints
// (chartTints, or a fillOpacity tint on a Cell), and destructive only for a
// loss/negative/target-miss series; keep the semantic aliases for single-meaning uses.
export const chartCssVars = {
  // Series
  revenue: 'var(--color-chart-1)',
  transactions: 'var(--color-chart-2)',
  commissions: 'var(--color-chart-3)',
  cac: 'var(--color-chart-4)',
  chart1: 'var(--color-chart-1)',
  chart2: 'var(--color-chart-2)',
  chart3: 'var(--color-chart-3)',
  chart4: 'var(--color-chart-4)',

  // Semantic
  positive: 'var(--color-success)',
  negative: 'var(--color-destructive)',
  neutral: 'var(--color-primary)',
  warning: 'var(--color-warning)',
  primary: 'var(--color-primary)',
  secondary: 'var(--color-secondary)',
  success: 'var(--color-success)',
  destructive: 'var(--color-destructive)',
  copper: 'var(--color-accent)',
  copperText: 'var(--color-accent-text)',

  // UI lines
  grid: 'var(--color-border)',
  axis: 'var(--color-muted-foreground)',
  axisLine: 'var(--color-input)', // non-text axis/reference lines, 3.56:1 vs card

  // Text
  text: 'var(--color-muted-foreground)', // legend / axis title / pie label text, 7.33:1
  textStrong: 'var(--color-popover-foreground)', // tooltip label and item text, 18.49:1

  // Surfaces
  background: 'var(--color-background)',
  card: 'var(--color-card)',
  cardForeground: 'var(--color-card-foreground)',
  border: 'var(--color-border)',
  popover: 'var(--color-popover)',
  popoverForeground: 'var(--color-popover-foreground)',
  mutedForeground: 'var(--color-muted-foreground)',
} as const

// Opaque tints: a chart token mixed with --color-card in sRGB. A tint is a colour, not
// an opacity, so it also reaches Recharts' legend icon (which ignores
// fill/strokeOpacity). chart1 at 60% renders #5989ac, 3.71:1 against the card.
export const chartTints = {
  chart1: 'color-mix(in srgb, var(--color-chart-1) 60%, var(--color-card))',
} as const

// Segment color mapping for categorical data. Segments drawn together get pairwise
// distinct chart tokens; destructive only marks the loss-risk segment.
export const segmentColors = {
  // Customer segments
  Champions: chartCssVars.chart2,
  Loyal: chartCssVars.chart1,
  Potential: chartCssVars.chart4,
  'At Risk': chartCssVars.chart3,
  "Can't Lose": chartCssVars.destructive,

  // Channel segments
  'Certified Partners': chartCssVars.chart2,
  'Legacy Partners': chartCssVars.chart1,
  'Direct Sales': chartCssVars.chart3,
  'Inactive Partners': chartCssVars.chart4,

  // Generic segments
  high: chartCssVars.success,
  medium: chartCssVars.warning,
  low: chartCssVars.destructive,
} as const

// ============================================================================
// CHART CONFIGURATION
// ============================================================================

export const chartConfig = {
  // Standard margins for all charts
  margins: {
    small: { top: 10, right: 20, left: 10, bottom: 10 },
    medium: { top: 20, right: 30, left: 20, bottom: 20 },
    large: { top: 30, right: 40, left: 30, bottom: 30 },
  },

  // Animation settings
  animation: {
    duration: 1500,
    delay: 300,
    stagger: 300,
  },

  // Typography
  fontSize: {
    small: 10,
    medium: 12,
    large: 14,
  },

  // Spacing
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
  },

  // Fonts
  fonts: {
    family: 'var(--font-family)',
    sizes: {
      xs: '11px',
      sm: '12px',
      md: '14px',
      lg: '16px',
    },
  },
} as const

// ============================================================================
// CHART STYLES
// ============================================================================

// One tooltip surface for every chart (25.1): popover tokens, card-role radius, border,
// shadow-lg. Class twin TOOLTIP_SURFACE_CLASSES below; parity pinned by charts.test.ts.
export const tooltipStyles = {
  backgroundColor: 'var(--color-popover)',
  borderRadius: 'var(--radius-card)',
  border: '1px solid var(--color-border)',
  color: 'var(--color-popover-foreground)',
  boxShadow: 'var(--shadow-lg)',
  padding: '12px',
} as const

// Class-based tooltips (ChartTooltipContent, LeadSourceTooltip) draw the same surface.
export const TOOLTIP_SURFACE_CLASSES =
  'rounded-card border border-border bg-popover text-popover-foreground shadow-lg'

// Grid styling
export const gridStyles = {
  strokeDasharray: '3 3',
  stroke: chartCssVars.grid,
  strokeOpacity: 0.3,
} as const

// The horizontal-only dashed grid of the project charts (full opacity, unlike gridStyles).
export const horizontalGridProps = {
  strokeDasharray: '3 3',
  stroke: chartCssVars.grid,
  vertical: false,
} as const

// Axis styling
export const axisStyles = {
  stroke: chartCssVars.axis,
  fontSize: chartConfig.fontSize.medium,
  tickLine: false,
  axisLine: {
    stroke: chartCssVars.axisLine,
  },
} as const

// Recharts colours legend item text with the series colour unless labelStyle.color is set.
export const legendProps = { labelStyle: { color: chartCssVars.text } } as const

// Recharts colours tooltip item text with the series colour unless itemStyle/labelStyle are set.
export const tooltipProps = {
  contentStyle: tooltipStyles,
  itemStyle: { color: chartCssVars.textStrong },
  labelStyle: { color: chartCssVars.textStrong },
} as const

// Common dot/point styling for line charts
const dotStyles = {
  strokeWidth: 2,
  r: 4,
  fill: chartCssVars.background,
} as const

const activeDotStyles = {
  r: 6,
  strokeWidth: 2,
} as const

// Common bar styling
const barStyles = {
  radius: [4, 4, 0, 0] as [number, number, number, number],
} as const

// Chart type configurations
export const chartTypeConfigs = {
  line: {
    type: 'monotone' as const,
    strokeWidth: 2,
    dot: dotStyles,
    activeDot: activeDotStyles,
  },

  bar: {
    ...barStyles,
  },

  area: {
    type: 'monotone' as const,
    strokeWidth: 2,
    fillOpacity: 0.6,
  },
} as const

// ============================================================================
// FORMATTERS
// ============================================================================

export const formatters = {
  [CHART_FORMAT_TYPES.DEFAULT]: (value: number): string => value.toString(),
  [CHART_FORMAT_TYPES.CURRENCY]: (value: number): string =>
    formatCurrency(value, {
      minimumFractionDigits: value >= 1000000 ? 1 : 0,
      maximumFractionDigits: value >= 1000000 ? 1 : 0,
    }),
  [CHART_FORMAT_TYPES.PERCENTAGE]: (value: number): string =>
    formatPercentage(value, { decimals: 1 }),
  [CHART_FORMAT_TYPES.THOUSANDS]: (value: number): string =>
    value >= 1000 ? formatCompactNumber(value) : value.toString(),
  [CHART_FORMAT_TYPES.COMPACT]: (value: number): string => formatCompactNumber(value),
  [CHART_FORMAT_TYPES.CUSTOM_EXAMPLE]: (value: number): string => `Val: ${value}`,
} as const satisfies Record<ChartFormatType, (value: number) => string>

export function formatValue(
  value: number,
  format: ChartFormatType = CHART_FORMAT_TYPES.DEFAULT
): string {
  return formatters[format](value)
}
