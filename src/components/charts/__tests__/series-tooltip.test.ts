// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { seriesTooltipFormatter } from '../series-tooltip'

const band = (d: { low: number; high: number }) => [d.low, d.high]
const money = (v: number) => `$${v}`

describe('seriesTooltipFormatter', () => {
  const format = seriesTooltipFormatter(
    {
      revenue: [money, 'Revenue'],
      share: [(v) => `${v}%`, 'Share'],
      count: [(v) => v, 'Count'],
    },
    { dataKey: band, format: money, label: 'Confidence Interval', missing: 'N/A' }
  )

  it('formats a listed series by dataKey, whatever its display name', () => {
    expect(format(1200, 'Display name', { dataKey: 'revenue' })).toEqual(['$1200', 'Revenue'])
    expect(format('12.5', 'share', { dataKey: 'share' })).toEqual(['12.5%', 'Share'])
    expect(format(7, 'Count', { dataKey: 'count' })).toEqual([7, 'Count'])
  })

  it('reads a missing value as 0', () => {
    expect(format(undefined, 'x', { dataKey: 'revenue' })).toEqual(['$0', 'Revenue'])
    expect(format(null, 'x', { dataKey: 'count' })).toEqual([0, 'Count'])
  })

  it('keeps the numeric value and series name of an unlisted entry', () => {
    expect(format(3, 'Other', { dataKey: 'other' })).toEqual([3, 'Other'])
    expect(format(3, undefined, undefined)).toEqual([3, ''])
    // Object prototype keys are not rows.
    expect(format(3, 'toString', { dataKey: 'toString' })).toEqual([3, 'toString'])
  })

  it('reads the range Area by its dataKey function as low – high', () => {
    expect(format([10, 20], 'Confidence Interval', { dataKey: band })).toEqual([
      '$10 – $20',
      'Confidence Interval',
    ])
    expect(format([10, null], 'Confidence Interval', { dataKey: band })).toEqual([
      'N/A',
      'Confidence Interval',
    ])
    expect(format(15, 'Confidence Interval', { dataKey: band })).toEqual([
      'N/A',
      'Confidence Interval',
    ])
  })

  it('without a range row, a function dataKey is an unlisted entry', () => {
    const plain = seriesTooltipFormatter({ revenue: [money, 'Revenue'] })
    expect(plain(5, 'Band', { dataKey: band })).toEqual([5, 'Band'])
  })
})
