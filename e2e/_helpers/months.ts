/**
 * Independent America/Chicago oracle for the case-study month windows (churn-retention
 * and lead-attribution). Imports nothing from src: it re-derives the expected labels
 * so the e2e fails if the generators drift. Not a spec.
 */
import { chicagoYearMonth, REVENUE_KPI_REVALIDATE_SECONDS } from './quarters'

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WINDOW_MONTHS = 12

/**
 * ISR window plus the 1-hour CDN-Cache-Control edge TTL on /projects/*. The service
 * cache key carries the month, so there is no in-memory lag term.
 */
const CASE_STUDY_MONTH_MAX_LAG_MS = (REVENUE_KPI_REVALIDATE_SECONDS + 3600) * 1000

function windowMonths(now: Date): { name: string; year: number }[] {
  const { year, month } = chicagoYearMonth(now)
  const last = year * 12 + month
  const months: { name: string; year: number }[] = []
  for (let i = WINDOW_MONTHS - 1; i >= 0; i--) {
    const idx = last - i
    months.push({ name: SHORT_MONTHS[idx % 12] ?? '', year: Math.floor(idx / 12) })
  }
  return months
}

function expectedChurnMonthLabels(now: Date = new Date()): string[] {
  return windowMonths(now).map((m) => `${m.name} ${m.year}`)
}

function expectedLeadTrendMonthLabels(now: Date = new Date()): string[] {
  return windowMonths(now).map((m) => m.name)
}

function withLag(labels: (now: Date) => string[], now: Date): string[][] {
  const current = labels(now)
  const lagged = labels(new Date(now.getTime() - CASE_STUDY_MONTH_MAX_LAG_MS))
  return lagged.join() === current.join() ? [current] : [current, lagged]
}

export function acceptableChurnMonthWindows(now: Date = new Date()): string[][] {
  return withLag(expectedChurnMonthLabels, now)
}

export function acceptableLeadTrendMonthWindows(now: Date = new Date()): string[][] {
  return withLag(expectedLeadTrendMonthLabels, now)
}
