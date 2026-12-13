// @vitest-environment node
import { describe, expect, it } from 'vitest'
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

describe('resolveDateBound: timestamps are exact instants', () => {
  it.each(['start', 'end'] as const)('%s', (edge) => {
    expect(iso('2026-07-15T12:00:00Z', edge)).toBe('2026-07-15T12:00:00.000Z')
    expect(iso('2026-07-15T12:00:00-05:00', edge)).toBe('2026-07-15T17:00:00.000Z')
  })

  it.each(['garbage', '', '+010000-01-01', '0000-01-01T00:00:00Z'])('rejects %j', (value) => {
    expect(resolveDateBound(value, 'start')).toBeNull()
  })
})

describe('resolveDateBound: boundary post', () => {
  it('a 22:30 Chicago post belongs to its own day', () => {
    const post = new Date('2026-07-16T03:30:00Z').getTime()
    expect(post <= (resolveDateBound('2026-07-15', 'end')?.getTime() ?? 0)).toBe(true)
    expect(post > (resolveDateBound('2026-07-14', 'end')?.getTime() ?? 0)).toBe(true)
  })
})
