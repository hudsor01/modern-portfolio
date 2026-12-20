// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { experience } from '@/app/resume/data/constants'
import { YEARS_EXPERIENCE_VALUE } from '@/lib/stats'
import { resumeSpan } from './_resume-periods'

/**
 * Phase 49 D-20: the bio rule keys on the persona facts the writer prompt hands
 * the model (the headline tenure, the Thryv tenure, the service span, the
 * résumé titles, the MOS and the employers). They are unexported constants in
 * bio-boilerplate.ts, so this reads them from the source and checks them
 * against their sources: src/lib/stats.ts and the résumé data. A change there
 * fails here instead of leaving the rule on the old figures.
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

const SERVICE_COMPANY = 'Texas Army National Guard'

/** The regex fragment a `const NAME =` string line holds (one line, or the next line). */
function fragment(name: string): string {
  const line = new RegExp(`^const ${name} =\\s*'([^']+)'$`, 'm').exec(RULE)
  expect(line, `${name} in src/lib/bio-boilerplate.ts`).not.toBeNull()
  return (line?.[1] ?? '').replace(/\\\\/g, '\\')
}

/** The alternatives of a `(?:a|b|c)` fragment, with `\s+` read as a space. */
function alternatives(name: string): string[] {
  const source = fragment(name)
  const inner = /^\(\?:(.*)\)$/.exec(source)?.[1]
  expect(inner, `${name} is one (?:…|…) group`).toBeTruthy()
  return (inner ?? '').split('|').map((alt) => alt.replace(/\\s\+/g, ' '))
}

const civilian = experience.filter((row) => row.company !== SERVICE_COMPANY)
const service = experience.filter((row) => row.company === SERVICE_COMPANY)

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

  it('the persona titles are the civilian résumé titles', () => {
    const titles = civilian.flatMap((row) => row.title.split(' & ').map((title) => title.trim()))
    expect(new Set(alternatives('PERSONA_TITLE'))).toEqual(new Set(titles))
  })

  it('the IT Specialist title and the MOS are the service row’s', () => {
    expect(service).toHaveLength(1)
    const [, title = '', mos = ''] = /^(.+?)\s*\((\w+)\)$/.exec(service[0]?.title ?? '') ?? []
    expect(new RegExp(`^${fragment('IT_SPECIALIST')}$`, 'u').test(title), title).toBe(true)
    expect(RULE).toContain(`'\\\\(${mos}\\\\)'`)
    expect(RULE).toContain(`'${mos.toLowerCase()}': '${mos}'`)
    expect(RULE).toContain(`'${title.toLowerCase()}': '${title}'`)
  })

  it('the employers are the civilian résumé companies', () => {
    const companies = new Set(civilian.map((row) => row.company.split(/[\s,]/)[0]))
    expect(new Set(alternatives('EMPLOYER_NAME'))).toEqual(companies)
  })
})
