// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { experience } from '@/app/resume/data/constants'
import { YEARS_EXPERIENCE } from '@/lib/stats'
import { filesUnder, rel } from './source-scan'

/**
 * Guard for HDR-05 / D-16: every prose years-of-experience claim derives from
 * YEARS_EXPERIENCE in src/lib/stats.ts, so "Ten years" and "10+" can never disagree.
 * Any small count of years is caught (1-40 or one-twenty / a dozen, digits or words,
 * `+` / `plus`, spaced, hyphenated, `&nbsp;`, `{' '}` JSX splits, `yrs`), plus
 * "decade(s)". A figure that is not the headline claim is allow-listed by exact phrase
 * and occurrence, with a reason. public/llms.txt cannot import stats.ts, so it is
 * pinned to it instead: it states the figure, and only as `${YEARS_EXPERIENCE} years`.
 * Tests are excluded (they keep literals as an independent oracle).
 */

const ALLOWED_FILE = 'src/lib/stats.ts'
const LLMS = 'public/llms.txt'

const COUNT = [
  '[1-9]',
  String.raw`[1-3]\d`,
  '40',
  ...'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' '
  ),
  String.raw`(?:a\s+)?dozen`,
].join('|')
/** Whitespace (incl. U+00A0), hyphen, `&nbsp;`, `&#160;`, or a JSX `{' '}` / `{" "}` / {`  `} split. */
const SEP = String.raw`(?:\s|-|&nbsp;|&#160;|&#xa0;|\{\s*(?:'\s*'|"\s*"|\x60\s*\x60)\s*\})`
const YEARS_CLAIM = new RegExp(
  String.raw`\b(?:${COUNT})(?:\s*\+|\s*plus)?${SEP}*(?:years?|yrs?)\b|\bdecades?\b`,
  'gi'
)

/** Each entry excuses one occurrence of `phrase` (the exact matched text) in `file`. */
const ALLOWLIST = [
  {
    file: 'src/lib/bio-boilerplate.ts',
    phrase: 'decades',
    reason:
      'TENURE regex in the career-summary detector (matches an author opener stating "a decade" / "two decades"); detection code, not a claim',
  },
  {
    file: 'src/lib/resume-print-text.ts',
    phrase: '10+Years',
    reason: 'doc comment showing the broken render "10+Years" the print extractor avoids',
  },
  {
    file: 'src/lib/resume-print-text.ts',
    phrase: '10+ Years',
    reason:
      'doc comment describing how the YEARS_EXPERIENCE stat renders ("10+ Years"); not a claim',
  },
  {
    file: 'src/app/resume/page.tsx',
    phrase: 'eight years',
    reason:
      'Thryv tenure (April 2016 - November 2024), not the headline figure; pinned to the résumé periods below',
  },
  {
    file: 'src/app/resume/page.tsx',
    phrase: 'six years',
    reason:
      'Army National Guard tenure (March 2005 - March 2011); pinned to the résumé periods below',
  },
  {
    file: 'src/app/resume/data/constants.ts',
    phrase: 'six years',
    reason: 'Army National Guard tenure in the résumé summary; pinned to the résumé periods below',
  },
  {
    file: 'src/data/blog-slug-renames.json',
    phrase: '12-years',
    reason:
      'retired blog slug kept as a redirect source (renamed away from the "12 years" claim); a URL, not copy',
  },
  {
    file: 'src/lib/data-service/generators/year-over-year.ts',
    phrase: 'one year',
    reason: 'code comment about the anchored year in the generator arithmetic; not a claim',
  },
  {
    file: 'scripts/resume-pdf.ts',
    phrase: 'eight years',
    reason: 'FORBIDDEN list: the generator refuses a résumé PDF that still says "eight years"',
  },
]

function findYearsClaims(text: string): string[] {
  return text.replace(/\s+/g, ' ').match(YEARS_CLAIM) ?? []
}

/** Why llms.txt disagrees with stats.ts; empty when it states the figure, only as stats.ts does. */
function llmsYearsProblems(text: string): string[] {
  const claims = findYearsClaims(text)
  if (claims.length === 0) return [`no years figure (expected "${YEARS_EXPERIENCE} years")`]
  return claims
    .filter((claim) => claim !== `${YEARS_EXPERIENCE} years`)
    .map((claim) => `"${claim}" (expected "${YEARS_EXPERIENCE} years")`)
}

const SKIP = (name: string) => ['__tests__', 'node_modules', '.next'].includes(name)
const PATTERN = /\.(ts|tsx|js|mjs|json|css|md|txt)$/

function scannedFiles(): string[] {
  return ['src', 'drizzle', 'scripts']
    .flatMap((root) => filesUnder(root, PATTERN, SKIP))
    .filter((f) => !/\.test\.tsx?$/.test(f))
    .map(rel)
    .filter((f) => f !== ALLOWED_FILE)
}

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** Months from the first start to the last end of a company's résumé rows ("Month YYYY - Month YYYY"). */
function tenureMonths(company: string): number {
  const month = (s: string) => {
    const [name = '', year = ''] = s.trim().split(' ')
    expect(MONTHS, `${company}: ${s}`).toContain(name)
    return Number(year) * 12 + MONTHS.indexOf(name)
  }
  const spans = experience
    .filter((row) => row.company === company)
    .map((row) => row.period.split(' - ').map(month))
  expect(spans.length, company).toBeGreaterThan(0)
  return (
    Math.max(...spans.map(([, end = 0]) => end)) - Math.min(...spans.map(([start = 0]) => start))
  )
}

describe('years single source (HDR-05, D-16)', () => {
  it('no hardcoded years claim outside stats.ts', () => {
    const problems: string[] = []
    for (const file of scannedFiles()) {
      const unexcused = [...ALLOWLIST.filter((a) => a.file === file)]
      for (const phrase of findYearsClaims(read(file))) {
        const i = unexcused.findIndex((a) => a.phrase === phrase)
        if (i >= 0) unexcused.splice(i, 1)
        else problems.push(`${file}: ${phrase}`)
      }
    }
    expect(problems).toEqual([])
  })

  it('every allowlist entry has a reason and still excuses an occurrence', () => {
    const files = new Set(scannedFiles())
    for (const file of new Set(ALLOWLIST.map((a) => a.file))) {
      expect(files.has(file), file).toBe(true)
      const entries = ALLOWLIST.filter((a) => a.file === file)
      const claims = findYearsClaims(read(file))
      for (const entry of entries) {
        expect(entry.reason.trim().length, `${file}: ${entry.phrase}`).toBeGreaterThan(0)
        const expected = entries.filter((e) => e.phrase === entry.phrase).length
        expect(
          claims.filter((c) => c === entry.phrase),
          `${file}: ${entry.phrase}`
        ).toHaveLength(expected)
      }
    }
  })

  it('the allow-listed résumé tenures agree with the résumé periods', () => {
    const thryv = tenureMonths('Thryv')
    expect(Math.floor(thryv / 12)).toBe(8)
    expect(thryv % 12).toBeGreaterThan(0)
    expect(tenureMonths('Texas Army National Guard')).toBe(6 * 12)
    expect(read('src/app/resume/page.tsx').replace(/\s+/g, ' ')).toContain(
      'over eight years in revenue operations and business systems at Thryv and six years as an Army IT specialist'
    )
    expect(read('src/app/resume/data/constants.ts')).toContain(
      'after six years as an IT specialist in the Texas Army National Guard'
    )
  })

  it('detects hardcoded claims however they are written', () => {
    for (const bad of [
      'Ten years',
      'ten\n   years',
      '10 years',
      '10+ years',
      '10+Years',
      'Ten+ years',
      '10 plus years',
      '10-year veteran',
      'ten-year career',
      '10 year track record',
      '10+ yrs',
      '12 years in revops',
      'eleven years',
      'twenty-year',
      '40 years',
      'a dozen years',
      '10&nbsp;years',
      '10&#160;years',
      '10 years',
      "Ten{' '}years",
      '10+{" "}years',
      'a decade',
      'decades',
      'decade-long',
      'eight years',
      'six years',
    ]) {
      expect(findYearsClaims(bad), bad).not.toEqual([])
    }
    for (const ok of [
      `$${'{'}YEARS_EXPERIENCE} years`,
      '{YEARS_EXPERIENCE} years',
      'year-over-year',
      'fiscal year 2025',
      'in 2024 years later',
      '41 years',
      '12 months',
      'yearly',
    ]) {
      expect(findYearsClaims(ok), ok).toEqual([])
    }
  })

  it('public/llms.txt states the years figure, only as stats.ts does', () => {
    expect(llmsYearsProblems(read(LLMS))).toEqual([])
  })

  it('the llms.txt pin rejects a missing or different figure', () => {
    const ok = `Revenue Operations Professional with ${YEARS_EXPERIENCE} years of experience.`
    expect(llmsYearsProblems(ok)).toEqual([])
    expect(llmsYearsProblems('Revenue Operations Professional.')).toHaveLength(1)
    for (const bad of ['12 years', 'ten years', '10 years', '10-year', 'a decade', '11+ years']) {
      expect(llmsYearsProblems(`${ok} ${bad}`), bad).toHaveLength(1)
    }
  })
})
