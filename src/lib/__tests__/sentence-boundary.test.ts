// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { firstSentence } from '../sentence-boundary'

describe('firstSentence', () => {
  it('ends at the first real sentence end', () => {
    expect(firstSentence('Forecasts slip. Reps guess.')).toBe('Forecasts slip.')
    expect(firstSentence('Is it data? No.')).toBe('Is it data?')
    expect(firstSentence('He said “stop.” Then left.')).toBe('He said “stop.”')
  })

  it('reads through abbreviations and initials', () => {
    expect(firstSentence('When I was at Thryv Inc. I managed it. Later.')).toBe(
      'When I was at Thryv Inc. I managed it.'
    )
    expect(firstSentence('The U.S. Army taught me. Then RevOps.')).toBe('The U.S. Army taught me.')
    expect(firstSentence('Dr. Jones agreed. Fine.')).toBe('Dr. Jones agreed.')
  })

  it('treats a lowercase continuation as mid-sentence', () => {
    expect(firstSentence('Use e.g. Salesforce. Then go.')).toBe('Use e.g. Salesforce.')
    expect(firstSentence('v2.0 shipped. Done.')).toBe('v2.0 shipped.')
  })

  it('returns the whole text when there is no sentence end', () => {
    expect(firstSentence('No terminator here')).toBe('No terminator here')
    expect(firstSentence('')).toBe('')
  })
})
