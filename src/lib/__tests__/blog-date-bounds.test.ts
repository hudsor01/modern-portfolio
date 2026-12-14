// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveDateBound } from '../data-formatters'

const iso = (value: string, edge: 'start' | 'end') => resolveDateBound(value, edge)?.toISOString()

describe('resolveDateBound: date-only values are America/Chicago days', () => {
  it.each([
    ['2026-01-15', 'start', '2026-01-15T06:00:00.000Z'],
    ['2026-01-15', 'end', '2026-01-16T05:59:59.999Z'],
    ['2026-07-15', 'start', '2026-07-15T05:00:00.000Z'],
    ['2026-07-15', 'end', '2026-07-16T04:59:59.999Z'],
    ['2026-03-08', 'start', '2026-03-08T06:00:00.000Z'],
    ['2026-03-08', 'end', '2026-03-09T04:59:59.999Z'],
    ['2026-11-01', 'start', '2026-11-01T05:00:00.000Z'],
    ['2026-11-01', 'end', '2026-11-02T05:59:59.999Z'],
    ['2024-02-29', 'start', '2024-02-29T06:00:00.000Z'],
  ] as const)('%s %s -> %s', (value, edge, expected) => {
    expect(iso(value, edge)).toBe(expected)
  })

  it('spring-forward day spans 23 h and fall-back day 25 h', () => {
    const span = (day: string) =>
      (resolveDateBound(day, 'end')?.getTime() ?? 0) -
      (resolveDateBound(day, 'start')?.getTime() ?? 0) +
      1
    expect(span('2026-03-08')).toBe(23 * 3_600_000)
    expect(span('2026-11-01')).toBe(25 * 3_600_000)
  })

  it.each(['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-01-00', '0000-01-01'])(
    'rejects impossible date %s',
    (value) => {
      expect(resolveDateBound(value, 'start')).toBeNull()
      expect(resolveDateBound(value, 'end')).toBeNull()
    }
  )

  it('keeps years 1-99 (never maps to 19xx)', () => {
    expect(resolveDateBound('0001-01-01', 'start')?.getUTCFullYear()).toBe(1)
    expect(resolveDateBound('0099-12-31', 'start')?.getUTCFullYear()).toBe(99)
  })

  it('clamps the end of 9999-12-31', () => {
    expect(iso('9999-12-31', 'end')).toBe('9999-12-31T23:59:59.999Z')
    expect(iso('9999-12-31', 'start')).toBe('9999-12-31T06:00:00.000Z')
  })
})

describe('resolveDateBound: independent of how ICU renders years', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  // ICU versions disagree on years before 1 CE ("1 BC", "0", "-0"); CI's Node read
  // 0001-01-01 as year 0 when the offset came from the year/era parts. Rewrite
  // those parts the other ways and the bounds must not move.
  it.each([
    [
      'era AD, year 0',
      [
        { type: 'era', value: 'AD' },
        { type: 'year', value: '0' },
      ],
    ],
    ['no era, year -0', [{ type: 'year', value: '-0' }]],
    [
      'era BC, year 0',
      [
        { type: 'era', value: 'BC' },
        { type: 'year', value: '0' },
      ],
    ],
  ] as const)('%s', (_label, yearParts) => {
    const cases = ['0001-01-01', '0099-12-31', '2026-03-08', '2026-11-01'] as const
    const expected = cases.flatMap((v) => [iso(v, 'start'), iso(v, 'end')])
    const real = Intl.DateTimeFormat.prototype.formatToParts
    vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(function (
      this: Intl.DateTimeFormat,
      date
    ) {
      const parts = real.call(this, date).filter((p) => p.type !== 'era' && p.type !== 'year')
      return [...yearParts, ...parts]
    })
    expect(cases.flatMap((v) => [iso(v, 'start'), iso(v, 'end')])).toEqual(expected)
    expect(resolveDateBound('0001-01-01', 'start')?.getUTCFullYear()).toBe(1)
  })
})

describe('resolveDateBound: timestamps are exact instants', () => {
  it.each(['start', 'end'] as const)('%s', (edge) => {
    expect(iso('2026-07-15T12:00:00Z', edge)).toBe('2026-07-15T12:00:00.000Z')
    expect(iso('2026-07-15T12:00:00-05:00', edge)).toBe('2026-07-15T17:00:00.000Z')
  })

  it.each([
    ['2026-01-15T10:00Z', '2026-01-15T10:00:00.000Z'],
    ['2026-01-15T10:00:30Z', '2026-01-15T10:00:30.000Z'],
    ['2026-01-15T10:00:30.5Z', '2026-01-15T10:00:30.500Z'],
    ['2026-01-15T10:00:30.123456789Z', '2026-01-15T10:00:30.123Z'],
    ['2026-01-15T10:00+05:30', '2026-01-15T04:30:00.000Z'],
    ['2026-01-15T10:00:00-06:00', '2026-01-15T16:00:00.000Z'],
    ['2026-01-15T10:00:00+00:00', '2026-01-15T10:00:00.000Z'],
    ['2026-01-15T10:00:00-00:00', '2026-01-15T10:00:00.000Z'],
    ['2026-01-15T23:30:00-23:59', '2026-01-16T23:29:00.000Z'],
    ['2024-02-29T00:00:00Z', '2024-02-29T00:00:00.000Z'],
    ['2026-12-31T23:59:59.999Z', '2026-12-31T23:59:59.999Z'],
    ['0050-06-01T12:00:00Z', '0050-06-01T12:00:00.000Z'],
    ['0000-12-31T23:00:00-05:00', '0001-01-01T04:00:00.000Z'],
    ['9999-12-31T23:59:59Z', '9999-12-31T23:59:59.000Z'],
  ])('accepts the offset date-time %s as %s', (value, expected) => {
    expect(iso(value, 'start')).toBe(expected)
    expect(iso(value, 'end')).toBe(expected)
  })

  it.each([
    'garbage',
    '',
    '+010000-01-01',
    '0000-01-01T00:00:00Z',
    // Legacy Date parsing used to read these as some local or UTC midnight.
    '1',
    '2026',
    '2026-01',
    '2026/01/15',
    'Jan 15 2026',
    '2026-1-5',
    // No offset: the instant would depend on the server's timezone.
    '2026-01-15T10:00',
    '2026-01-15T10:00:00',
    '2026-01-15T10:00:00.000',
    // Impossible fields roll over in Date; they are rejected here.
    '2026-02-30T00:00:00Z',
    '2026-02-29T00:00:00Z',
    '2026-13-01T00:00:00Z',
    '2026-00-10T00:00:00Z',
    '2026-01-00T00:00:00Z',
    '2026-01-15T24:00:00Z',
    '2026-01-15T10:60:00Z',
    '2026-01-15T10:00:60Z',
    '2026-01-15T10:00:00+24:00',
    '2026-01-15T10:00:00+05:60',
    // Shapes ISO 8601 allows but this API does not take.
    '2026-01-15T10Z',
    '2026-01-15T10:00:00.Z',
    '2026-01-15T10:00:00.1234567890Z',
    '2026-01-15T10:00:00+0500',
    '2026-01-15T10:00:00+05',
    '2026-01-15 10:00:00Z',
    '2026-01-15t10:00:00z',
    ' 2026-01-15T10:00:00Z',
    '2026-01-15T10:00:00Z ',
    '2026-01-15T10:00:00Z[America/Chicago]',
    // Instants outside UTC years 1-9999.
    '9999-12-31T23:00:00-05:00',
    '0001-01-01T00:00:00+00:01',
  ])('rejects %j', (value) => {
    expect(resolveDateBound(value, 'start')).toBeNull()
    expect(resolveDateBound(value, 'end')).toBeNull()
  })

  it('parses a 100k-character near miss in linear time', () => {
    const value = `2026-01-15T10:00:00.${'1'.repeat(100_000)}Z`
    const t0 = performance.now()
    expect(resolveDateBound(value, 'start')).toBeNull()
    expect(performance.now() - t0).toBeLessThan(50)
  })
})

describe('resolveDateBound: boundary post', () => {
  it('a 22:30 Chicago post belongs to its own day', () => {
    const post = new Date('2026-07-16T03:30:00Z').getTime()
    expect(post <= (resolveDateBound('2026-07-15', 'end')?.getTime() ?? 0)).toBe(true)
    expect(post > (resolveDateBound('2026-07-14', 'end')?.getTime() ?? 0)).toBe(true)
  })
})
