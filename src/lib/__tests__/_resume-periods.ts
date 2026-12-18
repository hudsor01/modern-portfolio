import { expect } from 'vitest'
import { experience } from '@/app/resume/data/constants'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/**
 * The first start and the last end of a company's résumé rows ("Month YYYY -
 * Month YYYY"), each as year * 12 + month index.
 */
export function resumeSpan(company: string): [start: number, end: number] {
  const month = (s: string) => {
    const [name = '', year = ''] = s.trim().split(' ')
    expect(MONTHS, `${company}: ${s}`).toContain(name)
    return Number(year) * 12 + MONTHS.indexOf(name)
  }
  const spans = experience
    .filter((row) => row.company === company)
    .map((row) => row.period.split(' - ').map(month))
  expect(spans.length, company).toBeGreaterThan(0)
  return [
    Math.min(...spans.map(([start = 0]) => start)),
    Math.max(...spans.map(([, end = 0]) => end)),
  ]
}
