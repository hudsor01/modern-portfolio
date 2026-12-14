/**
 * Comprehensive data formatting utilities for UI consistency
 * Consolidates all formatting functions to ensure consistent data presentation
 * across all project pages as per Requirements 8.1, 8.2, 8.4, 8.5
 */

/**
 * Currency formatting options
 */
interface CurrencyFormatOptions extends Intl.NumberFormatOptions {
  compact?: boolean
  showSymbol?: boolean
}

/**
 * Percentage formatting options
 */
interface PercentageFormatOptions {
  decimals?: number
  showSign?: boolean
  multiplier?: number // For cases where input is already in percentage (100 = 100%)
}

/**
 * Number formatting options
 */
interface NumberFormatOptions extends Intl.NumberFormatOptions {
  compact?: boolean
  suffix?: string
}

/**
 * Date formatting options
 */
/**
 * Every date the site renders is pinned to this zone so server and client
 * output agree regardless of the runtime timezone.
 */
const DISPLAY_TIME_ZONE = 'America/Chicago'

/** Calendar-date-only strings (YYYY-MM-DD) keep their day: formatted in UTC. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

interface DateFormatOptions extends Omit<Intl.DateTimeFormatOptions, 'timeZone'> {
  relative?: boolean
  includeTime?: boolean
}

/**
 * Trend/Growth indicator options
 */
interface TrendFormatOptions {
  showArrow?: boolean
  showSign?: boolean
  format?: 'percentage' | 'number' | 'currency'
  decimals?: number
}

/**
 * Time period formatting options
 */
interface TimePeriodFormatOptions {
  format?: 'short' | 'long' | 'abbreviated'
  includeYear?: boolean
}

/**
 * Format currency values consistently across all project pages
 * Requirement 8.1: THE Component_Library SHALL format currency values consistently
 */
export function formatCurrency(value: number, options: CurrencyFormatOptions = {}): string {
  const {
    compact = false,
    showSymbol = true,
    minimumFractionDigits = 0,
    maximumFractionDigits = 0,
    ...intlOptions
  } = options

  if (compact) {
    return formatCompactCurrency(value, { showSymbol, ...intlOptions })
  }

  // Ensure maximumFractionDigits is at least as large as minimumFractionDigits
  const adjustedMaxFractionDigits = Math.max(minimumFractionDigits, maximumFractionDigits)

  const formatter = new Intl.NumberFormat('en-US', {
    style: showSymbol ? 'currency' : 'decimal',
    currency: 'USD',
    minimumFractionDigits,
    maximumFractionDigits: adjustedMaxFractionDigits,
    ...intlOptions,
  })

  return formatter.format(value)
}

const COMPACT_TIERS = [
  { divisor: 1_000_000_000, suffix: 'B' },
  { divisor: 1_000_000, suffix: 'M' },
  { divisor: 1_000, suffix: 'K' },
] as const

/**
 * Scale to the K/M/B tier with one trimmed decimal ("1.2K", "1M"), or null below 1,000.
 * Rounds first and promotes when the rounded value reaches 1000 of the tier
 * (999_950 -> "1M", not "1000K").
 */
function compactScale(value: number): string | null {
  const abs = Math.abs(value)
  const start = COMPACT_TIERS.findIndex((t) => abs >= t.divisor)
  if (start === -1) return null
  const round1 = (n: number, divisor: number): number => Math.round((n / divisor) * 10) / 10
  let tier = COMPACT_TIERS[start]
  let rounded = round1(abs, tier?.divisor ?? 1)
  const higher = start > 0 ? COMPACT_TIERS[start - 1] : undefined
  if (rounded >= 1000 && higher) {
    tier = higher
    rounded = round1(abs, higher.divisor)
  }
  const sign = value < 0 ? '-' : ''
  return `${sign}${rounded.toFixed(1).replace(/\.0$/, '')}${tier?.suffix ?? ''}`
}

/**
 * Format currency with compact notation (K, M, B)
 */
export function formatCompactCurrency(
  value: number,
  options: Omit<CurrencyFormatOptions, 'compact'> = {}
): string {
  const { showSymbol = true } = options
  const symbol = showSymbol ? '$' : ''
  const compact = compactScale(value)
  if (compact) return `${symbol}${compact}`

  return formatCurrency(value, { ...options, compact: false })
}

/**
 * Format percentage values consistently across all project pages
 * Requirement 8.2: THE Component_Library SHALL use uniform percentage formatting
 */
export function formatPercentage(value: number, options: PercentageFormatOptions = {}): string {
  const { decimals = 1, showSign = false, multiplier = 1 } = options

  // Handle different input formats (0.25 vs 25 for 25%)
  const normalizedValue = multiplier === 100 ? value / 100 : value

  const formatter = new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    signDisplay: showSign ? 'always' : 'auto',
  })

  return formatter.format(normalizedValue)
}

/**
 * Plain "NN.N%" — a pre-scaled number rendered with one decimal and NO thousands
 * separator (e.g. 2217 → "2217.0%"). Distinct from formatPercentage(), which
 * uses Intl percent style (÷100 + grouping). Single source for the per-project
 * `formatPercent` helpers that shipped this exact output.
 */
export function formatPercentPlain(value: number): string {
  return `${value.toFixed(1)}%`
}

/**
 * USD with whole-dollar default below $1M, switching to 1-decimal Intl-compact
 * (e.g. "$1.2M") at/above $1M — NOT the K-abbreviating formatCompactCurrency.
 * Single source for the project pages that shipped this threshold behavior.
 */
export function formatCurrencyCompactMillions(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: value >= 1_000_000 ? 1 : 0,
    notation: value >= 1_000_000 ? 'compact' : 'standard',
  }).format(value)
}

/**
 * Format numbers with consistent thousands separators
 */
export function formatNumber(value: number, options: NumberFormatOptions = {}): string {
  const {
    compact = false,
    suffix = '',
    minimumFractionDigits = 0,
    maximumFractionDigits = 0,
    ...intlOptions
  } = options

  if (compact) {
    return formatCompactNumber(value) + suffix
  }

  // Ensure maximumFractionDigits is at least as large as minimumFractionDigits
  const adjustedMaxFractionDigits = Math.max(minimumFractionDigits, maximumFractionDigits)

  const formatter = new Intl.NumberFormat('en-US', {
    minimumFractionDigits,
    maximumFractionDigits: adjustedMaxFractionDigits,
    ...intlOptions,
  })

  return formatter.format(value) + suffix
}

/**
 * Format numbers with compact notation (K, M, B)
 */
export function formatCompactNumber(value: number): string {
  // Same trailing-".0" rule as formatCompactCurrency: 1000 -> "1K", 1200 -> "1.2K".
  const compact = compactScale(value)
  if (compact) return compact
  return value.toString()
}

/**
 * Format dates consistently across all project pages
 * Requirement 8.5: THE Component_Library SHALL use consistent date formatting
 */
export function formatDate(date: Date | string | number, options: DateFormatOptions = {}): string {
  const {
    relative = false,
    includeTime = false,
    year = 'numeric',
    month = 'short',
    day = 'numeric',
    ...intlOptions
  } = options

  const dateObj = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date

  if (relative) {
    return formatRelativeDate(dateObj)
  }

  const formatOptions: Intl.DateTimeFormatOptions = {
    year,
    month,
    day,
    ...(includeTime && {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }),
    ...intlOptions,
    timeZone: typeof date === 'string' && DATE_ONLY.test(date) ? 'UTC' : DISPLAY_TIME_ZONE,
  }

  return new Intl.DateTimeFormat('en-US', formatOptions).format(dateObj)
}

/**
 * Year and month (0-11) of an instant on the America/Chicago calendar
 * (or another zone, for date-only inputs that must keep their calendar day).
 */
export function getDisplayYearMonth(
  now: Date = new Date(),
  timeZone: string = DISPLAY_TIME_ZONE
): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now)
  const year = Number(parts.find((p) => p.type === 'year')?.value)
  const month = Number(parts.find((p) => p.type === 'month')?.value) - 1
  return { year, month }
}

/** Latest instant Postgres timestamp encoding accepts from this app (year 9999). */
const MAX_QUERYABLE = Date.parse('9999-12-31T23:59:59.999Z')

let zoneClock: Intl.DateTimeFormat | undefined

/** Offset (ms) of the display zone from UTC at `instant`; Intl only, no local-time methods. */
function zoneOffsetMs(instant: number): number {
  // Only the wall-clock day of month and time of day are read, never the year or
  // era: ICU versions render years before 1 CE differently ("1 BC", "0", "-0"),
  // and the offset never needs them. iso8601 keeps the day of month proleptic
  // Gregorian (ICU's default calendar reads dates before 1582 as Julian).
  zoneClock ??= new Intl.DateTimeFormat('en-US', {
    calendar: 'iso8601',
    timeZone: DISPLAY_TIME_ZONE,
    hourCycle: 'h23',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })
  const parts = zoneClock.formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const utc = new Date(Math.floor(instant / 1000) * 1000)
  const wallSeconds = (get('hour') * 60 + get('minute')) * 60 + get('second')
  const utcSeconds = (utc.getUTCHours() * 60 + utc.getUTCMinutes()) * 60 + utc.getUTCSeconds()
  const raw = wallSeconds - utcSeconds
  // |offset| < 24 h, so a different day of month means the wall clock is on the
  // previous day (raw > 0) or the next day (raw < 0).
  const dayShift = get('day') === utc.getUTCDate() ? 0 : raw > 0 ? -86_400 : 86_400
  return (raw + dayShift) * 1000
}

/** Start of the display-zone calendar day whose UTC midnight is `utcDayMs`. */
function chicagoMidnight(utcDayMs: number): number {
  const first = utcDayMs - zoneOffsetMs(utcDayMs)
  return utcDayMs - zoneOffsetMs(first)
}

/**
 * ISO 8601 date-time with an explicit offset: YYYY-MM-DDTHH:mm[:ss[.fraction]]
 * then Z or ±hh:mm. Fixed shape with no nested quantifiers, so matching is linear.
 */
const ISO_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:Z|([+-])(\d{2}):(\d{2}))$/

/** UTC midnight of a calendar date, or null when the date does not exist (2026-02-30). */
function utcCalendarDay(year: number, month: number, day: number): Date | null {
  const d = new Date(0)
  // setUTCFullYear, never Date.UTC: Date.UTC maps years 0-99 to 1900-1999.
  d.setUTCFullYear(year, month - 1, day)
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
    ? d
    : null
}

/** The exact instant of an offset ISO 8601 date-time, or null when any field is out of range. */
function parseIsoInstant(value: string): Date | null {
  const m = ISO_INSTANT.exec(value)
  if (!m) return null
  const [, y, mo, d, h, mi, s = '0', fraction = '', sign, oh = '0', om = '0'] = m
  if (Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null
  if (Number(oh) > 23 || Number(om) > 59) return null
  const day = utcCalendarDay(Number(y), Number(mo), Number(d))
  if (day === null) return null
  const offsetMs = (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om)) * 60_000
  const ms = Number(fraction.slice(0, 3).padEnd(3, '0'))
  const instant = new Date(
    day.getTime() + ((Number(h) * 60 + Number(mi)) * 60 + Number(s)) * 1000 + ms - offsetMs
  )
  const year = instant.getUTCFullYear()
  return year < 1 || year > 9999 ? null : instant
}

/**
 * Resolve a query-string date bound to an instant. Two forms only:
 * - a date-only value (YYYY-MM-DD) is an America/Chicago calendar day: 'start'
 *   is its first millisecond, 'end' its last;
 * - an ISO 8601 date-time with an explicit offset (`2026-01-15T10:00Z`,
 *   `2026-01-15T10:00:00.5-06:00`) is that exact instant (sub-millisecond
 *   digits are dropped).
 * Returns null for anything else (`1`, `2026-01`, a local time with no offset,
 * `2026/01/15`), for impossible fields (2026-02-30, 24:00, +25:00), and for
 * instants outside UTC years 1-9999. The end of 9999-12-31 is clamped to
 * 9999-12-31T23:59:59.999Z. Uses UTC arithmetic only, so the result never
 * depends on the server's timezone.
 */
export function resolveDateBound(value: string, edge: 'start' | 'end'): Date | null {
  if (!DATE_ONLY.test(value)) return parseIsoInstant(value)
  const y = Number(value.slice(0, 4))
  if (y < 1) return null
  const d = utcCalendarDay(y, Number(value.slice(5, 7)), Number(value.slice(8, 10)))
  if (d === null) return null
  if (edge === 'start') return new Date(chicagoMidnight(d.getTime()))
  d.setUTCDate(d.getUTCDate() + 1)
  return new Date(Math.min(chicagoMidnight(d.getTime()) - 1, MAX_QUERYABLE))
}

/**
 * Format relative dates (e.g., "2 days ago", "in 3 weeks")
 */
export function formatRelativeDate(date: Date): string {
  // Handle invalid dates
  if (Number.isNaN(date.getTime())) {
    return 'Invalid date'
  }

  const now = new Date()
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000)

  // Handle cases where the difference is not finite
  if (!Number.isFinite(diffInSeconds)) {
    return 'Invalid date'
  }

  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

  if (Math.abs(diffInSeconds) < 60) return rtf.format(-diffInSeconds, 'second')
  if (Math.abs(diffInSeconds) < 3600) return rtf.format(-Math.floor(diffInSeconds / 60), 'minute')
  if (Math.abs(diffInSeconds) < 86400) return rtf.format(-Math.floor(diffInSeconds / 3600), 'hour')
  if (Math.abs(diffInSeconds) < 2592000)
    return rtf.format(-Math.floor(diffInSeconds / 86400), 'day')
  if (Math.abs(diffInSeconds) < 31536000)
    return rtf.format(-Math.floor(diffInSeconds / 2592000), 'month')

  return rtf.format(-Math.floor(diffInSeconds / 31536000), 'year')
}

/**
 * Format time periods consistently (e.g., "Q1 2024", "Jan-Mar 2024")
 * Requirement 8.5: THE Component_Library SHALL use consistent time period representations
 */
export function formatTimePeriod(
  startDate: Date | string,
  endDate: Date | string,
  options: TimePeriodFormatOptions = {}
): string {
  const { format = 'short', includeYear = true } = options

  const start = typeof startDate === 'string' ? new Date(startDate) : startDate
  const end = typeof endDate === 'string' ? new Date(endDate) : endDate
  // Same rule as formatDate: date-only strings keep their calendar day (UTC).
  const startZone =
    typeof startDate === 'string' && DATE_ONLY.test(startDate) ? 'UTC' : DISPLAY_TIME_ZONE
  const endZone = typeof endDate === 'string' && DATE_ONLY.test(endDate) ? 'UTC' : DISPLAY_TIME_ZONE
  const fmt = (d: Date, timeZone: string, opts: Intl.DateTimeFormatOptions): string =>
    d.toLocaleDateString('en-US', { ...opts, timeZone })

  const startYear = getDisplayYearMonth(start, startZone).year
  const endYear = getDisplayYearMonth(end, endZone).year
  const sameYear = startYear === endYear

  switch (format) {
    case 'short':
      if (sameYear) {
        const startMonth = fmt(start, startZone, { month: 'short' })
        const endMonth = fmt(end, endZone, { month: 'short' })
        return includeYear ? `${startMonth}-${endMonth} ${startYear}` : `${startMonth}-${endMonth}`
      }
      return `${fmt(start, startZone, { month: 'short', year: '2-digit' })}-${fmt(end, endZone, { month: 'short', year: '2-digit' })}`

    case 'long':
      if (sameYear) {
        const startMonth = fmt(start, startZone, { month: 'long' })
        const endMonth = fmt(end, endZone, { month: 'long' })
        return includeYear
          ? `${startMonth} - ${endMonth} ${startYear}`
          : `${startMonth} - ${endMonth}`
      }
      return `${fmt(start, startZone, { month: 'long', year: 'numeric' })} - ${fmt(end, endZone, { month: 'long', year: 'numeric' })}`

    case 'abbreviated':
      return `${fmt(start, startZone, { month: 'numeric', day: 'numeric' })}-${fmt(end, endZone, { month: 'numeric', day: 'numeric' })}${includeYear ? `/${startYear}` : ''}`

    default:
      return formatTimePeriod(startDate, endDate, { ...options, format: 'short' })
  }
}

/**
 * Format metric comparison and growth indicators consistently
 * Requirement 8.4: THE Component_Library SHALL provide standardized metric comparison and growth indicators
 */
export function formatTrend(value: number, options: TrendFormatOptions = {}): string {
  const { showArrow = true, showSign = true, format = 'percentage', decimals = 1 } = options

  let formattedValue: string

  switch (format) {
    case 'currency':
      formattedValue = formatCurrency(Math.abs(value), {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
      break
    case 'number':
      formattedValue = formatNumber(Math.abs(value), {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
      break
    default:
      formattedValue = formatPercentage(Math.abs(value), { decimals })
      break
  }

  const sign = value >= 0 ? '+' : '-'
  const arrow = value >= 0 ? '↗' : '↘'

  let result = formattedValue

  if (showSign && format !== 'percentage') {
    result = `${sign}${result}`
  }

  if (showArrow) {
    result = `${arrow} ${result}`
  }

  return result
}

/**
 * Format growth indicators with direction and styling context
 */
export function formatGrowthIndicator(
  value: number,
  options: TrendFormatOptions = {}
): {
  formatted: string
  direction: 'up' | 'down' | 'neutral'
  variant: 'success' | 'destructive' | 'secondary'
} {
  const formatted = formatTrend(value, options)

  let direction: 'up' | 'down' | 'neutral'
  let variant: 'success' | 'destructive' | 'secondary'

  if (value > 0) {
    direction = 'up'
    variant = 'success'
  } else if (value < 0) {
    direction = 'down'
    variant = 'destructive'
  } else {
    direction = 'neutral'
    variant = 'secondary'
  }

  return { formatted, direction, variant }
}

/**
 * Format duration in a human-readable format
 */
export function formatDuration(
  milliseconds: number,
  options: { format?: 'short' | 'long' } = {}
): string {
  const { format = 'short' } = options

  const seconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (days > 0) {
    return format === 'long' ? `${days} day${days !== 1 ? 's' : ''}` : `${days}d`
  }
  if (hours > 0) {
    return format === 'long' ? `${hours} hour${hours !== 1 ? 's' : ''}` : `${hours}h`
  }
  if (minutes > 0) {
    return format === 'long' ? `${minutes} minute${minutes !== 1 ? 's' : ''}` : `${minutes}m`
  }

  return format === 'long' ? `${seconds} second${seconds !== 1 ? 's' : ''}` : `${seconds}s`
}
