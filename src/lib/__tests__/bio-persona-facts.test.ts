// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { YEARS_EXPERIENCE_VALUE } from '@/lib/stats'
import { resumeSpan } from './_resume-periods'

/**
 * Phase 49 D-20: the bio rule keys on the persona facts the writer prompt hands
 * the model (the headline tenure, the Thryv tenure, the service span). They are
 * unexported constants in bio-boilerplate.ts, so this reads them from the
 * source and checks them against their sources: src/lib/stats.ts and the
 * résumé data. A change there fails here instead of leaving the rule on the old
 * figures.
 */
const RULE = readFileSync(join(process.cwd(), 'src/lib/bio-boilerplate.ts'), 'utf8')

const WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
]

/** The [digits, word] pair a `const NAME = ['…', '…'] as const` line holds. */
function pair(name: string): [string, string] {
  const line = new RegExp(`^const ${name} = \\['([^']+)', '([^']+)'\\] as const$`, 'm').exec(RULE)
  expect(line, `${name} in src/lib/bio-boilerplate.ts`).not.toBeNull()
  return [line?.[1] ?? '', line?.[2] ?? '']
}

describe('bio rule persona facts', () => {
  it('the headline tenure is the one in stats.ts', () => {
    expect(pair('PERSONA_TENURE')).toEqual([
      String(YEARS_EXPERIENCE_VALUE),
      WORDS[YEARS_EXPERIENCE_VALUE],
    ])
  })

  it('the Thryv tenure is the whole years of the résumé rows', () => {
    const [start, end] = resumeSpan('Thryv')
    const years = Math.floor((end - start) / 12)
    expect(pair('THRYV_TENURE')).toEqual([String(years), WORDS[years]])
  })

  it('the service span is the years of the résumé row', () => {
    const [start, end] = resumeSpan('Texas Army National Guard')
    expect(pair('SERVICE_SPAN')).toEqual([
      String(Math.floor(start / 12)),
      String(Math.floor(end / 12)),
    ])
  })
})
