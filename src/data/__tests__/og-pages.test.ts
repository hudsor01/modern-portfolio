// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OG_PAGES, type OgPageKey, resolveOgPage } from '@/data/og-pages'
import { tools } from '@/data/tools'
import { CONTACT } from '@/lib/contact-info'
import { scannedSources, stripComments } from '@/lib/__tests__/source-scan'
import { REVENUE_IMPACT, REVENUE_IMPACT_LABEL } from '@/lib/stats'

const EXPECTED_KEYS = [
  'home',
  'about',
  'blog',
  'tools',
  'pipeline-coverage-calculator',
  'revops-maturity-scorecard',
  'projects',
  'resume',
  'contact',
  'privacy',
]

describe('OG_PAGES', () => {
  it('has exactly the fixed key set', () => {
    expect(Object.keys(OG_PAGES).sort()).toEqual([...EXPECTED_KEYS].sort())
  })

  it('keeps keys, headings and subtitles within budget', () => {
    for (const [key, entry] of Object.entries(OG_PAGES)) {
      expect(key).toMatch(/^[a-z0-9-]{1,60}$/)
      expect(entry.heading.length).toBeLessThanOrEqual(48)
      expect(entry.subtitle.length).toBeGreaterThan(0)
      expect(entry.subtitle.length).toBeLessThanOrEqual(80)
    }
  })

  it('names every tool by its catalog name', () => {
    for (const tool of tools) {
      expect(Object.hasOwn(OG_PAGES, tool.slug)).toBe(true)
      expect(OG_PAGES[tool.slug as OgPageKey].heading).toBe(tool.name)
    }
  })

  it('derives home, contact and privacy lines from their sources', () => {
    expect(OG_PAGES.home.subtitle).toBe(`${REVENUE_IMPACT} ${REVENUE_IMPACT_LABEL}`)
    expect(OG_PAGES.contact.subtitle).toBe(`${CONTACT.location.display} · Revenue Operations`)
    expect(OG_PAGES.privacy.subtitle).not.toContain('richardwhudsonjr.com')
  })

  it('imports only the stats and contact-info modules', () => {
    const source = readFileSync(join(process.cwd(), 'src/data/og-pages.ts'), 'utf8')
    const specifiers = [...source.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
    expect(specifiers.sort()).toEqual(['@/lib/contact-info', '@/lib/stats'])
  })
})

describe('resolveOgPage', () => {
  it('returns the registered entry', () => {
    expect(resolveOgPage('tools')).toBe(OG_PAGES.tools)
  })

  it.each([
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
    '',
    null,
    undefined,
    'a'.repeat(61),
    'TOOLS',
    '../x',
    'tools ',
  ])('falls back to home for %j', (key) => {
    expect(resolveOgPage(key)).toBe(OG_PAGES.home)
  })
})

describe('page references in src/app', () => {
  const sources = scannedSources(['src/app'])
  const literals: string[] = []
  for (const { source } of sources) {
    const src = stripComments(source)
    for (const m of src.matchAll(/\bogPage:\s*'([^']*)'|ogImageUrl\(\{\s*page:\s*'([^']*)'/g)) {
      literals.push((m[1] ?? m[2]) as string)
    }
  }

  it('finds the references (non-vacuity)', () => {
    expect(literals.length).toBeGreaterThanOrEqual(10)
  })

  it('references only registered keys', () => {
    expect(literals.filter((key) => !Object.hasOwn(OG_PAGES, key))).toEqual([])
  })

  it('references every registered key at least once', () => {
    expect(EXPECTED_KEYS.filter((key) => !literals.includes(key))).toEqual([])
  })
})
