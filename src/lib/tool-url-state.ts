/**
 * URL state for the tools. Every parser applies the same validators the fields use
 * (D-11): a value they reject, an empty value or an over-long one reads as null, so
 * nuqs falls back to the default, and nothing invalid is ever read or written. Defaults
 * serialise to no param (clearOnDefault). Values are rendered only as React text.
 */
import { createParser } from 'nuqs'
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
  return error === null ? resolveAmount(raw) : null
}

function percentUrlValue(raw: string, field: 'win' | 'qualified' | 'safety'): string | null {
  if (raw === '' || raw.length > MAX_URL_VALUE) return null
  if (!/^\d+(\.\d+)?$/.test(raw)) return null
  return percentFieldError(raw, false, field) === null ? raw : null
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

/** Scorecard answers: one character per question in order, 1-5 or '-' (unanswered). */
export const answersUrlParser = createParser<Record<string, number>>({
  parse(value) {
    if (value.length !== QUESTIONS.length) return null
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

/** Reason string for TabStateBoundary (see src/components/projects/tab-state-boundary.tsx). */
export const TOOL_URL_STATE_REASON =
  "A tool's inputs can come from the URL's query, which its static prerender cannot see."
