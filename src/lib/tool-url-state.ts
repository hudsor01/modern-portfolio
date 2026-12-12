/**
 * URL state for the tools. Every parser applies the same validators the fields use
 * (D-11): a value they reject, an empty value or an over-long one reads as null, so
 * nuqs falls back to the default, and nothing invalid is ever read or written. Defaults
 * serialise to no param (clearOnDefault). Values are rendered only as React text.
 */
import { createParser, createSerializer } from 'nuqs'
import {
  type AmountKind,
  amountInputError,
  CALCULATOR_DEFAULTS,
  type CalculatorInputs,
  percentFieldError,
  resolveAmount,
  targetFieldError,
} from '@/lib/pipeline-coverage'
import { QUESTIONS } from '@/lib/revops-maturity'

/** Longer raw values read as invalid: bounds the work done on a hostile URL. */
const MAX_URL_VALUE = 64

function moneyUrlValue(raw: string, kind: AmountKind): string | null {
  if (raw.trim() === '' || raw.length > MAX_URL_VALUE) return null
  const error = kind === 'target' ? targetFieldError(raw) : amountInputError(raw, 'amount')
  // Leading zeros are dropped so "007k" and "7k" share one URL ("7000").
  return error === null ? resolveAmount(raw).replace(/^0+(?=\d)/, '') : null
}

function percentUrlValue(raw: string, field: 'win' | 'qualified' | 'safety'): string | null {
  if (raw.trim() === '' || raw.length > MAX_URL_VALUE) return null
  // The same check the field runs, then one canonical spelling: every value the number
  // input accepts (".5", "1e1", "-0") round-trips as the number it means ("0.5", "10", "0").
  return percentFieldError(raw, false, field) === null ? String(Number(raw)) : null
}

const CALCULATOR_URL_FIELDS: Record<keyof CalculatorInputs, (raw: string) => string | null> = {
  target: (raw) => moneyUrlValue(raw, 'target'),
  win: (raw) => percentUrlValue(raw, 'win'),
  deal: (raw) => moneyUrlValue(raw, 'amount'),
  pipe: (raw) => moneyUrlValue(raw, 'amount'),
  qual: (raw) => percentUrlValue(raw, 'qualified'),
  safety: (raw) => percentUrlValue(raw, 'safety'),
}

function calculatorParser(key: keyof CalculatorInputs) {
  return createParser<string>({
    parse: CALCULATOR_URL_FIELDS[key],
    serialize: (value) => value,
  }).withDefault(CALCULATOR_DEFAULTS[key])
}

export const calculatorUrlParsers = {
  target: calculatorParser('target'),
  win: calculatorParser('win'),
  deal: calculatorParser('deal'),
  pipe: calculatorParser('pipe'),
  qual: calculatorParser('qual'),
  safety: calculatorParser('safety'),
}

/**
 * The full URL for a calculator record, built from the record itself rather than read
 * from the address bar, so Copy link never lags nuqs' throttled write.
 */
export const calculatorShareUrl = createSerializer(calculatorUrlParsers)

/** The URL record for the calculator's current field texts; null drops the param. */
export function calculatorUrlRecord(
  values: CalculatorInputs
): Record<keyof CalculatorInputs, string | null> {
  return {
    target: CALCULATOR_URL_FIELDS.target(values.target),
    win: CALCULATOR_URL_FIELDS.win(values.win),
    deal: CALCULATOR_URL_FIELDS.deal(values.deal),
    pipe: CALCULATOR_URL_FIELDS.pipe(values.pipe),
    qual: CALCULATOR_URL_FIELDS.qual(values.qual),
    safety: CALCULATOR_URL_FIELDS.safety(values.safety),
  }
}

function serializeAnswers(answers: Record<string, number>): string {
  return QUESTIONS.map((q) => {
    const n = answers[q.id]
    return Number.isInteger(n) && n !== undefined && n >= 1 && n <= 5 ? String(n) : '-'
  }).join('')
}

const ANSWERS_CODE = new RegExp(`^[1-5-]{${QUESTIONS.length}}$`)

/**
 * Scorecard answers: one character per question in order, 1-5 or '-' (unanswered).
 * Anything else (wrong length, any other character) is not a code and reads as null.
 */
export const answersUrlParser = createParser<Record<string, number>>({
  parse(value) {
    if (!ANSWERS_CODE.test(value)) return null
    const answers: Record<string, number> = {}
    QUESTIONS.forEach((q, i) => {
      const char = value[i] ?? ''
      if (/^[1-5]$/.test(char)) answers[q.id] = Number(char)
    })
    return answers
  },
  serialize: serializeAnswers,
  eq: (a, b) => serializeAnswers(a) === serializeAnswers(b),
}).withDefault({})

/** The scorecard's `a` param name, shared by the wrapper and its share URL. */
export const ANSWERS_PARAM = 'a'

/** The full URL for a set of answers (see calculatorShareUrl). */
export const answersShareUrl = createSerializer({ [ANSWERS_PARAM]: answersUrlParser })

/** Reason string for TabStateBoundary (see src/components/projects/tab-state-boundary.tsx). */
export const TOOL_URL_STATE_REASON =
  "A tool's inputs can come from the URL's query, which its static prerender cannot see."
