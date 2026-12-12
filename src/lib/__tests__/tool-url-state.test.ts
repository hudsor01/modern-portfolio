// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { TAB_STATE_REASON } from '@/components/projects/tab-state-boundary'
import { CALCULATOR_DEFAULTS } from '@/lib/pipeline-coverage'
import { QUESTIONS } from '@/lib/revops-maturity'
import {
  ANSWERS_PARAM,
  answersShareUrl,
  answersUrlParser,
  calculatorShareUrl,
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

  it.each([
    ['007', '7'],
    ['007k', '7000'],
    ['0.5k', '500'],
  ])('deal/pipe drop leading zeros: %s -> %s', (raw, out) => {
    expect(P.deal.parse(raw)).toBe(out)
  })

  it.each(['abc', '-1', '10.1b', ''])('deal/pipe rejects %j', (raw) => {
    expect(P.deal.parse(raw)).toBeNull()
    expect(P.pipe.parse(raw)).toBeNull()
  })

  it.each(['25', '40.5'])('win accepts %s', (raw) => {
    expect(P.win.parse(raw)).toBe(raw)
  })
  // Every spelling the number input accepts round-trips as the number it means.
  it.each([
    ['.5', '0.5'],
    ['1e1', '10'],
    ['2.5e1', '25'],
    ['040', '40'],
  ])('win %s -> %s', (raw, out) => {
    expect(P.win.parse(raw)).toBe(out)
  })
  it('qualified and safety read -0 as 0', () => {
    expect(P.qual.parse('-0')).toBe('0')
    expect(P.safety.parse('-0')).toBe('0')
  })
  it.each(['0', '150', '-5', '1e3', 'abc', '', 'Infinity'])('win rejects %j', (raw) => {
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

  it('rejects a code with any character other than 1-5 or -', () => {
    for (const bad of ['7', '0', 'x', ' ']) {
      expect(answersUrlParser.parse(bad + '3'.repeat(15))).toBeNull()
    }
  })

  it('round-trips and serialises empty', () => {
    expect(answersUrlParser.serialize({})).toBe('-'.repeat(16))
    const x = '2-2-1111-555533-'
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

describe('share URLs', () => {
  it('calculatorShareUrl writes the record and clears defaults and nulls', () => {
    const url = calculatorShareUrl('http://localhost/tools/pipeline-coverage-calculator?target=1', {
      target: '2500000',
      win: CALCULATOR_DEFAULTS.win,
      deal: null,
      pipe: '50000',
      qual: CALCULATOR_DEFAULTS.qual,
      safety: CALCULATOR_DEFAULTS.safety,
    })
    const parsed = new URL(url)
    expect(parsed.pathname).toBe('/tools/pipeline-coverage-calculator')
    expect([...parsed.searchParams.keys()].sort()).toEqual(['pipe', 'target'])
    expect(parsed.searchParams.get('target')).toBe('2500000')
  })

  it('answersShareUrl writes the code, and null removes it', () => {
    const base = 'http://localhost/tools/revops-maturity-scorecard'
    expect(
      new URL(answersShareUrl(base, { [ANSWERS_PARAM]: { p1: 3 } })).searchParams.get('a')
    ).toBe(`3${'-'.repeat(15)}`)
    expect(new URL(answersShareUrl(`${base}?a=x`, { [ANSWERS_PARAM]: null })).search).toBe('')
  })
})

describe('TOOL_URL_STATE_REASON', () => {
  it('is distinct and non-empty', () => {
    expect(TOOL_URL_STATE_REASON.length).toBeGreaterThan(0)
    expect(TOOL_URL_STATE_REASON).not.toBe(TAB_STATE_REASON)
  })
})
