// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { YEARS_EXPERIENCE } from '@/lib/stats'
import { filesUnder, rel } from './source-scan'

/**
 * Guard for HDR-05 / D-16: every prose years-of-experience claim derives from
 * YEARS_EXPERIENCE in src/lib/stats.ts, so "Ten years" and "10+" can never disagree.
 * public/llms.txt cannot import it, so it is scanned and pinned like contact-info.test.ts
 * pins it. Tests are excluded (they keep literals as an independent oracle).
 */

const ALLOWED_FILE = 'src/lib/stats.ts'
const YEARS_CLAIM = /\b(?:ten|10\+?)\s+years\b|\bdecades?\b/gi

const ALLOWLIST = [
  {
    file: 'src/lib/resume-print-text.ts',
    phrase: '10+ Years',
    reason:
      'doc comment describing how the YEARS_EXPERIENCE stat renders ("10+ Years"); not a claim',
  },
]

function findYearsClaims(text: string): string[] {
  return text.replace(/\s+/g, ' ').match(YEARS_CLAIM) ?? []
}

const SKIP = (name: string) => ['__tests__', 'node_modules', '.next'].includes(name)
const PATTERN = /\.(ts|tsx|js|mjs|json|css|md|txt)$/

function scannedFiles(): string[] {
  const files = ['src', 'drizzle', 'scripts']
    .flatMap((root) => filesUnder(root, PATTERN, SKIP))
    .filter((f) => !/\.test\.tsx?$/.test(f))
  files.push(join(process.cwd(), 'public/llms.txt'))
  return files.map(rel).filter((f) => f !== ALLOWED_FILE)
}

describe('years single source (HDR-05, D-16)', () => {
  it('no hardcoded years claim outside stats.ts', () => {
    const problems: string[] = []
    for (const file of scannedFiles()) {
      const text = readFileSync(join(process.cwd(), file), 'utf8')
      for (const phrase of findYearsClaims(text)) {
        if (ALLOWLIST.some((a) => a.file === file && a.phrase === phrase)) continue
        problems.push(`${file}: ${phrase}`)
      }
    }
    expect(problems).toEqual([])
  })

  it('every allowlisted phrase has a reason and is still present', () => {
    for (const entry of ALLOWLIST) {
      expect(entry.reason.trim().length).toBeGreaterThan(0)
      const text = readFileSync(join(process.cwd(), entry.file), 'utf8')
      expect(findYearsClaims(text)).toContain(entry.phrase)
    }
  })

  it('detects hardcoded claims and ignores interpolated or unrelated ones', () => {
    for (const bad of [
      'Ten years',
      'ten\n   years',
      '10 years',
      '10+ years',
      'a decade',
      'decades',
    ]) {
      expect(findYearsClaims(bad), bad).not.toEqual([])
    }
    for (const ok of [
      'eight years',
      'six years',
      '10+Years',
      `$${'{'}YEARS_EXPERIENCE} years`,
      '{YEARS_EXPERIENCE} years',
    ]) {
      expect(findYearsClaims(ok), ok).toEqual([])
    }
  })

  it('public/llms.txt makes no years claim that disagrees with stats.ts', () => {
    const text = readFileSync(join(process.cwd(), 'public/llms.txt'), 'utf8')
    for (const claim of findYearsClaims(text)) {
      expect(claim.toLowerCase()).toBe(`${YEARS_EXPERIENCE} years`)
    }
  })
})
