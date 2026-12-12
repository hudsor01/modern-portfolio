// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { TAB_STATE_REASON } from '@/components/projects/tab-state-boundary'
import { CALCULATOR_DEFAULTS } from '@/lib/pipeline-coverage'
import { QUESTIONS } from '@/lib/revops-maturity'
import {
  answersUrlParser,
  calculatorUrlParsers,
  calculatorUrlRecord,
  TOOL_URL_STATE_REASON,
} from '@/lib/tool-url-state'

const P = calculatorUrlParsers

describe('calculatorUrlParsers', () => {
  it.each([
    ['2500000', '2500000'],
    ['2.5m', '2500000'],
    ['$2,500,000', '2500000'],
  ])('target %s -> %s', (raw, out) => {
    expect(P.target.parse(raw)).toBe(out)
  })

  it.each(['abc', '', '0', '-5', '20000000000', '2.5.5k', '1'.repeat(65)])(
    'target rejects %j',
    (raw) => {
      expect(P.target.parse(raw)).toBeNull()
    }
  )

  it.each([
    ['50000', '50000'],
    ['0', '0'],
    ['500k', '500000'],
  ])('deal/pipe %s -> %s', (raw, out) => {
    expect(P.deal.parse(raw)).toBe(out)
    expect(P.pipe.parse(raw)).toBe(out)
  })

  it.each(['abc', '-1', '10.1b', ''])('deal/pipe rejects %j', (raw) => {
    expect(P.deal.parse(raw)).toBeNull()
    expect(P.pipe.parse(raw)).toBeNull()
  })

  it.each(['25', '40.5'])('win accepts %s', (raw) => {
    expect(P.win.parse(raw)).toBe(raw)
  })
  it.each(['0', '150', '-5', '1e1', 'abc', ''])('win rejects %j', (raw) => {
    expect(P.win.parse(raw)).toBeNull()
  })

  it('qualified and safety bounds', () => {
    expect(P.qual.parse('80')).toBe('80')
    expect(P.qual.parse('101')).toBeNull()
    expect(P.safety.parse('10')).toBe('10')
    expect(P.safety.parse('1001')).toBeNull()
  })

  it('defaults come from CALCULATOR_DEFAULTS', () => {
    expect(CALCULATOR_DEFAULTS).toEqual({
      target: '1000000',
      win: '25',
      deal: '',
      pipe: '',
      qual: '100',
      safety: '0',
    })
    for (const key of Object.keys(CALCULATOR_DEFAULTS) as (keyof typeof CALCULATOR_DEFAULTS)[]) {
      expect(P[key].defaultValue).toBe(CALCULATOR_DEFAULTS[key])
    }
  })

  it('calculatorUrlRecord normalises and drops invalid values', () => {
    expect(
      calculatorUrlRecord({
        target: '2.5M',
        win: '40',
        deal: '',
        pipe: 'abc',
        qual: '100',
        safety: '0',
      })
    ).toEqual({ target: '2500000', win: '40', deal: null, pipe: null, qual: '100', safety: '0' })
  })
})

describe('answersUrlParser', () => {
  it('pins the codec length', () => {
    expect(QUESTIONS.length).toBe(16)
  })

  it('parses a full string', () => {
    const a = answersUrlParser.parse('2222111155553333')
    expect(a).not.toBeNull()
    expect(Object.keys(a ?? {})).toHaveLength(16)
    expect(a?.p1).toBe(2)
    expect(a?.d1).toBe(1)
    expect(a?.t1).toBe(5)
    expect(a?.a1).toBe(3)
  })

  it('parses a partial string', () => {
    expect(answersUrlParser.parse(`3${'-'.repeat(15)}`)).toEqual({ p1: 3 })
  })

  it.each(['33', '3'.repeat(17), ''])('ignores wrong length %j', (raw) => {
    expect(answersUrlParser.parse(raw)).toBeNull()
  })

  it('treats out-of-range characters as unanswered', () => {
    for (const bad of ['7', '0', 'x']) {
      const a = answersUrlParser.parse(bad + '3'.repeat(15))
      expect(Object.keys(a ?? {})).toHaveLength(15)
      expect(a?.p1).toBeUndefined()
    }
  })

  it('round-trips and serialises empty', () => {
    expect(answersUrlParser.serialize({})).toBe('-'.repeat(16))
    const x = '2-2-1111-5555333-'
    const parsed = answersUrlParser.parse(x)
    expect(parsed).not.toBeNull()
    expect(answersUrlParser.serialize(parsed ?? {})).toBe(x)
  })

  it('eq ignores key order; default is {}', () => {
    expect(answersUrlParser.eq({}, {})).toBe(true)
    expect(answersUrlParser.eq({ p1: 1, p2: 2 }, { p2: 2, p1: 1 })).toBe(true)
    expect(answersUrlParser.eq({ p1: 1 }, { p1: 2 })).toBe(false)
    expect(answersUrlParser.defaultValue).toEqual({})
  })
})

describe('TOOL_URL_STATE_REASON', () => {
  it('is distinct and non-empty', () => {
    expect(TOOL_URL_STATE_REASON.length).toBeGreaterThan(0)
    expect(TOOL_URL_STATE_REASON).not.toBe(TAB_STATE_REASON)
  })
})
