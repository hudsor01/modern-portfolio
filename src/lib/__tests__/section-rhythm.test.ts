// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SECTION_RHYTHM } from '../section-rhythm'
import {
  classRegions,
  classTokenList,
  jsxAttributes,
  openingTags,
  rel,
  splitVariants,
  stripComments,
  walk,
} from './source-scan'

/**
 * Guard for SCALE-04: one vertical rhythm per section type, from
 * src/lib/section-rhythm.ts (owner decisions 2026-11-28).
 */

const HOW =
  'top-level sections use SECTION_RHYTHM from src/lib/section-rhythm.ts (owner decisions 2026-11-28); inner within-shell spacing is not a section'

type Kind = 'top' | 'band' | 'cta'
interface Site {
  file: string
  kind: Kind
  count: number
}

const SITES: Site[] = [
  { file: 'src/components/layout/home-page-content.tsx', kind: 'top', count: 1 },
  { file: 'src/components/layout/home-page-content.tsx', kind: 'band', count: 3 },
  { file: 'src/components/layout/home-page-content.tsx', kind: 'cta', count: 1 },
  { file: 'src/app/about/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/about/page.tsx', kind: 'band', count: 3 },
  { file: 'src/app/about/page.tsx', kind: 'cta', count: 1 },
  { file: 'src/app/contact/contact-client.tsx', kind: 'top', count: 1 },
  { file: 'src/app/contact/contact-client.tsx', kind: 'band', count: 1 },
  { file: 'src/app/projects/_components/projects-page-content.tsx', kind: 'top', count: 1 },
  { file: 'src/app/projects/_components/projects-page-content.tsx', kind: 'band', count: 1 },
  { file: 'src/components/projects/project-cta-section.tsx', kind: 'cta', count: 1 },
  { file: 'src/app/blog/[slug]/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/blog/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/blog/category/[slug]/page.tsx', kind: 'top', count: 1 },
  { file: 'src/components/projects/project-page-layout.tsx', kind: 'top', count: 1 },
  {
    file: 'src/app/projects/[slug]/_components/project-detail-client-boundary.tsx',
    kind: 'top',
    count: 1,
  },
  { file: 'src/app/resume/_components/resume-page-content.tsx', kind: 'top', count: 1 },
  { file: 'src/app/resume/view/resume-view-client.tsx', kind: 'top', count: 1 },
  { file: 'src/app/tools/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/tools/pipeline-coverage-calculator/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/tools/revops-maturity-scorecard/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/privacy/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/contact/sent/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/not-found.tsx', kind: 'top', count: 1 },
  { file: 'src/app/projects/[slug]/not-found.tsx', kind: 'top', count: 1 },
  { file: 'src/app/blog/[slug]/not-found.tsx', kind: 'top', count: 1 },
  { file: 'src/app/blog/category/[slug]/not-found.tsx', kind: 'top', count: 1 },
]

/** Raw vertical-rhythm tokens: the values SECTION_RHYTHM owns. */
const RAW_RHYTHM = /^(?:pt-24|lg:pt-32|lg:pb-\d+|lg:py-\d+)$/

/**
 * Inner padding that happens to share a token shape but is not a section. Each entry is
 * pinned by a staleness check below.
 */
const ALLOWLIST = [
  {
    file: 'src/app/blog/_components/blog-post-layout.tsx',
    token: 'lg:pb-14',
    reason: 'bottom padding of the post <article>, inside the page shell, not a section edge',
  },
]

const RHYTHM_FILE = 'src/lib/section-rhythm.ts'

function sources(): Array<{ path: string; source: string }> {
  return walk('src').map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))
}

function rawTokens(path: string, source: string): string[] {
  if (path === RHYTHM_FILE) return []
  const out: string[] = []
  for (const { literals } of classRegions(stripComments(source))) {
    for (const token of classTokenList(literals)) {
      if (!RAW_RHYTHM.test(token)) continue
      if (ALLOWLIST.some((a) => a.file === path && a.token === token)) continue
      out.push(`${path}: ${token}`)
    }
  }
  return [...new Set(out)]
}

function occurrences(src: string, needle: RegExp): number {
  return src.match(needle)?.length ?? 0
}

function siteMismatch(path: string, source: string, site: Site): string[] {
  const src = stripComments(source)
  const uses = occurrences(src, new RegExp(`SECTION_RHYTHM\\.${site.kind}\\b`, 'g'))
  const hooks = occurrences(src, new RegExp(`data-rhythm="${site.kind}"`, 'g'))
  const out: string[] = []
  if (uses !== site.count)
    out.push(`${path}: SECTION_RHYTHM.${site.kind} x${uses}, want ${site.count}`)
  if (hooks !== site.count)
    out.push(`${path}: data-rhythm="${site.kind}" x${hooks}, want ${site.count}`)
  return out
}

const KINDS = new Set<string>(['top', 'band', 'cta'])

/** data-rhythm values outside top|band|cta, and hooked tags that do not use the constant. */
function hookProblems(path: string, source: string): string[] {
  const src = stripComments(source)
  const out: string[] = []
  for (const m of src.matchAll(/data-rhythm="([^"]*)"/g)) {
    if (!KINDS.has(m[1]!)) out.push(`${path}: data-rhythm="${m[1]}"`)
  }
  for (const tag of ['section', 'div', 'main']) {
    for (const open of openingTags(src, tag)) {
      const value = jsxAttributes(open).get('data-rhythm')
      if (value === undefined) continue
      if (!/SECTION_RHYTHM\./.test(open))
        out.push(`${path}: <${tag} data-rhythm> without SECTION_RHYTHM`)
    }
  }
  return out
}

describe('section rhythm (SCALE-04)', () => {
  it('V1: constants carry the owner values; cta equals band', () => {
    expect(SECTION_RHYTHM.top).toBe('pt-24 pb-16 lg:pt-32 lg:pb-20')
    expect(SECTION_RHYTHM.band).toBe('py-16 lg:py-20')
    expect(SECTION_RHYTHM.cta).toBe(SECTION_RHYTHM.band)
    expect(Object.keys(SECTION_RHYTHM)).toEqual(['top', 'band', 'cta'])
  })

  it('V2: globals.css declares no section/rhythm @utility', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    expect(css.match(/@utility[^{]*(section|rhythm)/g) ?? []).toEqual([])
  })

  it('T1: the site table matches the source (31 sites, 21 files)', () => {
    expect(SITES.reduce((n, s) => n + s.count, 0)).toBe(31)
    expect(new Set(SITES.map((s) => s.file)).size).toBe(21)
    const problems = SITES.flatMap((s) =>
      siteMismatch(s.file, readFileSync(join(process.cwd(), s.file), 'utf8'), s)
    )
    expect(problems, HOW).toEqual([])
  })

  it('T2: no raw rhythm token outside section-rhythm.ts', () => {
    const hits = sources().flatMap((s) => rawTokens(s.path, s.source))
    expect(hits, HOW).toEqual([])
  })

  it('T2: every allowlist entry is justified and still present', () => {
    for (const a of ALLOWLIST) {
      expect(a.reason.length).toBeGreaterThan(0)
      const src = stripComments(readFileSync(join(process.cwd(), a.file), 'utf8'))
      const present = classRegions(src).some(({ literals }) =>
        classTokenList(literals).includes(a.token)
      )
      expect(present, `stale allowlist entry: ${a.file} no longer has ${a.token}`).toBe(true)
    }
  })

  it('T3: projects divider and CTA margins became rhythm padding', () => {
    const projects = stripComments(
      readFileSync(
        join(process.cwd(), 'src/app/projects/_components/projects-page-content.tsx'),
        'utf8'
      )
    )
    expect(projects).not.toMatch(/\bmb-20\b/)
    const cta = stripComments(
      readFileSync(join(process.cwd(), 'src/components/projects/project-cta-section.tsx'), 'utf8')
    )
    const root = openingTags(cta, 'section')[0] ?? ''
    expect(root).not.toMatch(/\bmt-16\b/)
    expect(root).not.toMatch(/\bmb-16\b/)
  })

  it('T4: every data-rhythm value is top|band|cta and sits on a SECTION_RHYTHM tag', () => {
    const hits = sources().flatMap((s) => hookProblems(s.path, s.source))
    expect(hits, HOW).toEqual([])
  })

  describe('seeded self-tests', () => {
    const FILE = 'src/app/example.tsx'

    it('reports every raw rhythm shape', () => {
      expect(rawTokens(FILE, '<div className="pt-24 pb-16 lg:pt-32 lg:pb-20">')).toEqual([
        `${FILE}: pt-24`,
        `${FILE}: lg:pt-32`,
        `${FILE}: lg:pb-20`,
      ])
      expect(rawTokens(FILE, '<div className="py-12 lg:py-16">')).toEqual([`${FILE}: lg:py-16`])
      expect(rawTokens(FILE, `<div className={cn('x', 'lg:pb-20')}>`)).toEqual([
        `${FILE}: lg:pb-20`,
      ])
    })

    it('reports an unknown data-rhythm value', () => {
      expect(hookProblems(FILE, '<section className="x" data-rhythm="hero">')).toContain(
        `${FILE}: data-rhythm="hero"`
      )
    })

    it('reports a data-rhythm tag that does not use the constant', () => {
      expect(hookProblems(FILE, '<section className="py-4" data-rhythm="band">')).toHaveLength(1)
    })

    it('reports a site-table count mismatch', () => {
      const src = `<div className={cn('relative', SECTION_RHYTHM.top)} data-rhythm="top" />`
      expect(siteMismatch(FILE, src, { file: FILE, kind: 'top', count: 2 })).toHaveLength(2)
    })

    it('reports a missing data-rhythm', () => {
      const src = `<div className={SECTION_RHYTHM.band} />`
      expect(siteMismatch(FILE, src, { file: FILE, kind: 'band', count: 1 })).toEqual([
        `${FILE}: data-rhythm="band" x0, want 1`,
      ])
    })

    it('passes the constant plus its hook (positive control)', () => {
      const src = `<div className={cn('relative', SECTION_RHYTHM.top)} data-rhythm="top" />`
      expect(rawTokens(FILE, src)).toEqual([])
      expect(hookProblems(FILE, src)).toEqual([])
      expect(siteMismatch(FILE, src, { file: FILE, kind: 'top', count: 1 })).toEqual([])
    })

    it('passes inner spacing (positive controls)', () => {
      expect(rawTokens(FILE, '<div className="pt-16 lg:pt-20">')).toEqual([])
      expect(rawTokens(FILE, '<div className="py-16 text-center">')).toEqual([])
    })

    it('reads variants the same way the guard does', () => {
      expect(splitVariants('lg:pt-32')).toEqual({ variants: ['lg'], utility: 'pt-32' })
    })
  })
})
