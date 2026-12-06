// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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
 *
 *  T1 site table   each pinned file uses each constant, with its data-rhythm hook, N times
 *  T1b shells      each route behind a shared shell renders that shell exactly once
 *  T2 raw rhythm   no section-scale vertical padding outside the constant (allowlisted
 *                  inner-spacing sites aside, each pinned to its element, exact class
 *                  string and count), no hand-rolled responsive pair on a section/main,
 *                  no vertical padding beside the constant on the tag that composes it
 *  T4 hooks        data-rhythm values are top|band|cta and sit on a SECTION_RHYTHM tag
 *  T5 unpinned     a file outside the table may not use SECTION_RHYTHM
 *  T6 routes       every page.tsx / not-found.tsx reaches a data-rhythm="top" site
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
  { file: 'src/components/tools/tool-page-shell.tsx', kind: 'top', count: 1 },
  { file: 'src/app/privacy/page.tsx', kind: 'top', count: 1 },
  { file: 'src/app/contact/sent/page.tsx', kind: 'top', count: 1 },
  { file: 'src/components/error/not-found-shell.tsx', kind: 'top', count: 1 },
]

/**
 * Route files whose top site lives in a shared shell (a SITES row above). T6 only proves a
 * route imports a module holding a top site, which another export of the same module
 * (ToolPageHeader beside ToolPageShell) would satisfy; T1b pins each route to rendering its
 * shell exactly once, and every route that imports a shell to a row here.
 */
const SHELLS: Record<string, string> = {
  ToolPageShell: 'src/components/tools/tool-page-shell.tsx',
  NotFoundShell: 'src/components/error/not-found-shell.tsx',
}
const SHELL_ROUTES: Array<{ file: string; shell: keyof typeof SHELLS }> = [
  { file: 'src/app/tools/page.tsx', shell: 'ToolPageShell' },
  { file: 'src/app/tools/pipeline-coverage-calculator/page.tsx', shell: 'ToolPageShell' },
  { file: 'src/app/tools/revops-maturity-scorecard/page.tsx', shell: 'ToolPageShell' },
  { file: 'src/app/not-found.tsx', shell: 'NotFoundShell' },
  { file: 'src/app/projects/[slug]/not-found.tsx', shell: 'NotFoundShell' },
  { file: 'src/app/blog/[slug]/not-found.tsx', shell: 'NotFoundShell' },
  { file: 'src/app/blog/category/[slug]/not-found.tsx', shell: 'NotFoundShell' },
]

/**
 * Section-scale vertical padding: any `py-|pt-|pb-` step of 10 (35px) or more, or an
 * arbitrary value, under any variant (`xl:`, `max-lg:`, `md:`, important). SECTION_RHYTHM
 * owns every value at that scale; anything else is inner spacing and must be allowlisted.
 */
const SECTION_SCALE = 10
function rawRhythm(token: string): boolean {
  const { utility } = splitVariants(token)
  const m = utility.match(/^p[ytb]-(?:(\d+(?:\.\d+)?)|\[[^\]]+\]|\([^)]+\))$/)
  if (!m) return false
  return m[1] === undefined || Number(m[1]) >= SECTION_SCALE
}

/** A vertical padding token with a responsive variant (`md:py-8`, `max-lg:pt-6`). */
const RESPONSIVE = /^(?:sm|md|lg|xl|2xl|min-\S+|max-\S+|@\S*)$/
function responsiveVerticalPadding(token: string): boolean {
  const { variants, utility } = splitVariants(token)
  return /^p[ytb]-/.test(utility) && variants.some((v) => RESPONSIVE.test(v))
}

/**
 * Inner padding at section scale that is not a section edge, pinned to its site: the
 * element (`tag`) in `file` whose className tokens are exactly `classes`, found exactly
 * `count` times. Only that element's own class region may carry the section-scale tokens
 * in `classes`; the same token on any other element of the file (a hand-rolled `<section
 * className="py-16">` beside an allowlisted empty state) is reported, and so is a second
 * copy of the site.
 */
interface AllowedSite {
  file: string
  tag: string
  classes: string
  count: number
  reason: string
}

const ALLOWLIST: AllowedSite[] = [
  {
    file: 'src/app/blog/_components/blog-post-layout.tsx',
    tag: 'article',
    classes: 'portfolio-container pb-10 lg:pb-14',
    count: 1,
    reason: 'bottom padding of the post <article>, inside the page shell, not a section edge',
  },
  {
    file: 'src/app/projects/_components/projects-explorer.tsx',
    tag: 'Card',
    classes: 'text-center py-24',
    count: 1,
    reason: 'empty-state Card padding inside the explorer, in the "All Case Studies" band',
  },
  {
    file: 'src/app/about/page.tsx',
    tag: 'div',
    classes: 'border-t border-border pt-16 lg:pt-20',
    count: 1,
    reason: 'divider above Certifications inside the Expertise band (border-t + padding)',
  },
  {
    file: 'src/app/blog/category/[slug]/page.tsx',
    tag: 'div',
    classes: 'py-16 text-center',
    count: 1,
    reason: 'empty-state message inside the category shell',
  },
  {
    file: 'src/app/blog/_components/blog-list.tsx',
    tag: 'div',
    classes: 'py-16 text-center',
    count: 1,
    reason: 'empty-state message inside the blog listing',
  },
  {
    file: 'src/components/layout/footer.tsx',
    tag: 'div',
    classes: 'w-full mx-auto px-4 sm:px-6 lg:px-8 max-w-7xl py-12',
    count: 1,
    reason: 'site footer chrome from the root layout, not a page section',
  },
  {
    file: 'src/components/projects/case-study-footer.tsx',
    tag: 'section',
    classes: 'mt-16 border-t border-border pt-12',
    count: 1,
    reason: 'case-study footer divider inside the shell (mt-16 pt-12, owner decision)',
  },
  {
    file: 'src/components/projects/project-preview.tsx',
    tag: 'div',
    classes: 'absolute inset-0 flex flex-col justify-center px-4 pt-12 pb-3',
    count: 2,
    reason:
      'generated preview art (metrics and rows layouts): clears the card header inside an absolute overlay',
  },
  {
    file: 'src/components/about/expertise-narrative.tsx',
    tag: 'div',
    classes: 'border-t border-border pt-12 lg:pt-16 animate-fade-in-up',
    count: 1,
    reason: 'divider between narrative blocks inside the Expertise band',
  },
  {
    file: 'src/components/blog/related-posts.tsx',
    tag: 'aside',
    classes: 'mt-0 border-t border-border pt-10',
    count: 1,
    reason: 'related-posts divider inside the post shell',
  },
]

/**
 * The className tokens of an opening tag, in order, joined by one space. Only the outer
 * `className=` region is read: it already holds every literal of a nested cn() call, and
 * `classRegions` also returns that cn() as its own region, which would list each token
 * twice (`py-16 text-center py-16 text-center`) and make a cn()-built site unpinnable.
 */
function tagClasses(open: string): string {
  const value = jsxAttributes(open).get('className')
  if (!value) return ''
  return classTokenList(classRegions(`className=${value}`)[0]?.literals ?? '').join(' ')
}

/** [start, end) of every opening tag named `tag` in `code` whose classes are exactly `classes`. */
function siteSpans(code: string, tag: string, classes: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let from = 0
  for (const open of openingTags(code, tag)) {
    const start = code.indexOf(open, from)
    from = start + open.length
    if (tagClasses(open) === classes) out.push([start, start + open.length])
  }
  return out
}

/**
 * The spans where `path`'s allowlisted sites sit, and a problem for each site found a
 * number of times other than its `count` (that site then exempts nothing).
 */
function allowedSpans(
  path: string,
  code: string,
  allowlist: AllowedSite[]
): { spans: Array<[number, number]>; problems: string[] } {
  const spans: Array<[number, number]> = []
  const problems: string[] = []
  for (const a of allowlist.filter((e) => e.file === path)) {
    const found = siteSpans(code, a.tag, a.classes)
    if (found.length === a.count) spans.push(...found)
    else
      problems.push(
        `${path}: allowlisted <${a.tag} className="${a.classes}"> x${found.length}, want ${a.count}`
      )
  }
  return { spans, problems }
}

const RHYTHM_FILE = 'src/lib/section-rhythm.ts'

function sources(): Array<{ path: string; source: string }> {
  return walk('src').map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))
}

/**
 * Hand-rolled rhythm: section-scale vertical padding anywhere (`rawRhythm`); a responsive
 * vertical padding pair on a `<section>` or `<main>` that does not compose SECTION_RHYTHM;
 * and any vertical padding beside SECTION_RHYTHM on the tag that composes it (an override
 * of the constant at some breakpoint).
 */
function rawTokens(path: string, source: string, allowlist = ALLOWLIST): string[] {
  if (path === RHYTHM_FILE) return []
  const code = stripComments(source)
  const { spans, problems } = allowedSpans(path, code, allowlist)
  const atSite = (index: number) => spans.some(([start, end]) => index >= start && index < end)
  const out: string[] = [...problems]
  for (const { index, literals } of classRegions(code)) {
    if (atSite(index)) continue
    for (const token of classTokenList(literals)) {
      if (rawRhythm(token)) out.push(`${path}: ${token}`)
    }
  }
  for (const tag of ['section', 'main', 'div', 'header', 'article']) {
    for (const open of openingTags(code, tag)) {
      const value = jsxAttributes(open).get('className')
      if (!value) continue
      const composed = /SECTION_RHYTHM\./.test(value)
      if (!composed && tag !== 'section' && tag !== 'main') continue
      for (const token of classRegions(`className=${value}`).flatMap((r) =>
        classTokenList(r.literals)
      )) {
        // Section-scale tokens were reported above unless this is an allowlisted site.
        if (rawRhythm(token)) continue
        const { variants, utility } = splitVariants(token)
        // print: restyles the résumé for paper, not the screen rhythm.
        const vertical = /^p[ytb]?-/.test(utility) && !variants.includes('print')
        if (composed ? vertical : responsiveVerticalPadding(token))
          out.push(`${path}: <${tag}> ${token}`)
      }
    }
  }
  return [...new Set(out)]
}

/** Non-test files that use SECTION_RHYTHM but have no row in the site table. */
function unpinnedFiles(files: Array<{ path: string; source: string }>, sites: Site[]): string[] {
  const pinned = new Set(sites.map((s) => s.file))
  return files
    .filter((f) => f.path !== RHYTHM_FILE && !pinned.has(f.path))
    .filter((f) => /\bSECTION_RHYTHM\b/.test(stripComments(f.source)))
    .map((f) => `${f.path}: uses SECTION_RHYTHM without a site-table row`)
}

const EXTENSIONS = ['.tsx', '.ts', '/index.tsx', '/index.ts']

/** Repo-relative module paths a file imports (static, re-export and dynamic), resolved. */
function importsOf(path: string, source: string): string[] {
  const out: string[] = []
  const code = stripComments(source)
  for (const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm)) {
    const spec = m[1]!
    let base: string
    if (spec === '@/db') base = 'src/db/index'
    else if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`
    else if (spec.startsWith('.')) base = join(dirname(path), spec)
    else continue
    const hit = EXTENSIONS.map((e) => `${base}${e}`).find((f) => existsSync(join(process.cwd(), f)))
    if (hit) out.push(hit)
  }
  return out
}

const TOP_HOOK = /data-rhythm="top"/

/** True when `path` or a module it imports (transitively, within src) renders a top site. */
function reachesTop(path: string, read: (p: string) => string, seen = new Set<string>()): boolean {
  if (seen.has(path)) return false
  seen.add(path)
  const source = read(path)
  if (TOP_HOOK.test(stripComments(source))) return true
  return importsOf(path, source).some((p) => reachesTop(p, read, seen))
}

/** Every route file that renders a page: page.tsx and not-found.tsx under src/app. */
const routeFiles = () =>
  walk('src/app')
    .map(rel)
    .filter((p) => /(?:^|\/)(?:page|not-found)\.tsx$/.test(p))
    .sort()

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

  it('T1: the site table matches the source (26 sites, 16 files)', () => {
    expect(SITES.reduce((n, s) => n + s.count, 0)).toBe(26)
    expect(new Set(SITES.map((s) => s.file)).size).toBe(16)
    const problems = SITES.flatMap((s) =>
      siteMismatch(s.file, readFileSync(join(process.cwd(), s.file), 'utf8'), s)
    )
    expect(problems, HOW).toEqual([])
  })

  it('T1b: every shell-backed route renders its shell exactly once', () => {
    expect(SHELL_ROUTES).toHaveLength(7)
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    for (const shell of Object.values(SHELLS)) expect(SITES.map((s) => s.file)).toContain(shell)
    const problems = SHELL_ROUTES.flatMap(({ file, shell }) => {
      const src = stripComments(read(file))
      const out: string[] = []
      if (!importsOf(file, src).includes(SHELLS[shell]!))
        out.push(`${file}: does not import ${SHELLS[shell]}`)
      const n = openingTags(src, shell).length
      if (n !== 1) out.push(`${file}: <${shell}> x${n}, want 1`)
      return out
    })
    expect(problems, HOW).toEqual([])
    const shellFiles = new Set(Object.values(SHELLS))
    const importers = routeFiles().filter((r) =>
      importsOf(r, read(r)).some((p) => shellFiles.has(p))
    )
    expect(importers.sort()).toEqual(SHELL_ROUTES.map((r) => r.file).sort())
  })

  it('T2: no raw rhythm token outside section-rhythm.ts', () => {
    const hits = sources().flatMap((s) => rawTokens(s.path, s.source))
    expect(hits, HOW).toEqual([])
  })

  it('T5: every file that uses SECTION_RHYTHM has a site-table row', () => {
    const files = sources().filter((s) => !/(?:__tests__\/|\.test\.tsx?$)/.test(s.path))
    expect(unpinnedFiles(files, SITES), HOW).toEqual([])
  })

  it('T6: every page and not-found route file reaches a data-rhythm="top" site', () => {
    const routes = routeFiles()
    // 29 page.tsx + 4 not-found.tsx today (find src/app -name page.tsx -o -name not-found.tsx).
    expect(routes.length).toBeGreaterThanOrEqual(33)
    for (const r of [
      'src/app/page.tsx',
      'src/app/projects/revenue-kpi/page.tsx',
      'src/app/not-found.tsx',
    ])
      expect(routes).toContain(r)
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    const missing = routes.filter((r) => !reachesTop(r, read))
    expect(
      missing,
      `${HOW}; each page's first block is SECTION_RHYTHM.top with data-rhythm="top"`
    ).toEqual([])
  })

  it('T2: every allowlisted site is justified, holds section-scale padding, and is found count times', () => {
    for (const a of ALLOWLIST) {
      expect(a.reason.length).toBeGreaterThan(0)
      expect(
        a.classes.split(' ').some(rawRhythm),
        `${a.file}: <${a.tag}> "${a.classes}" holds no section-scale padding: drop the row`
      ).toBe(true)
      const src = stripComments(readFileSync(join(process.cwd(), a.file), 'utf8'))
      expect(
        siteSpans(src, a.tag, a.classes).length,
        `allowlisted site: ${a.file} <${a.tag} className="${a.classes}">`
      ).toBe(a.count)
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
        `${FILE}: pb-16`,
        `${FILE}: lg:pt-32`,
        `${FILE}: lg:pb-20`,
      ])
      expect(rawTokens(FILE, '<div className="py-12 lg:py-16">')).toEqual([
        `${FILE}: py-12`,
        `${FILE}: lg:py-16`,
      ])
      expect(rawTokens(FILE, `<div className={cn('x', 'lg:pb-20')}>`)).toEqual([
        `${FILE}: lg:pb-20`,
      ])
    })

    it('reports hand-rolled section padding in any spelling', () => {
      const cases: Array<[string, string[]]> = [
        ['py-20 md:py-28', ['py-20', 'md:py-28']],
        ['pt-28 lg:pt-36', ['pt-28', 'lg:pt-36']],
        ['xl:py-24', ['xl:py-24']],
        ['md:pb-20', ['md:pb-20']],
        ['max-lg:pt-32', ['max-lg:pt-32']],
        ['py-10', ['py-10']],
        ['pt-[112px]', ['pt-[112px]']],
        ['lg:py-(--gap)', ['lg:py-(--gap)']],
        ['py-16!', ['py-16!']],
      ]
      for (const [classes, hits] of cases) {
        expect(rawTokens(FILE, `<div className="${classes}">`), classes).toEqual(
          hits.map((h) => `${FILE}: ${h}`)
        )
      }
    })

    it('reports a responsive padding pair on a section or main that skips SECTION_RHYTHM', () => {
      expect(rawTokens(FILE, '<section className="py-6 md:py-8">')).toEqual([
        `${FILE}: <section> md:py-8`,
      ])
      expect(rawTokens(FILE, '<main className="pt-8 lg:pt-9">')).toEqual([
        `${FILE}: <main> lg:pt-9`,
      ])
    })

    it('reports vertical padding beside SECTION_RHYTHM on the tag that composes it', () => {
      expect(rawTokens(FILE, `<main className={cn(SECTION_RHYTHM.top, 'md:pt-8')} />`)).toEqual([
        `${FILE}: <main> md:pt-8`,
      ])
      expect(rawTokens(FILE, `<div className={cn('p-6', SECTION_RHYTHM.band)} />`)).toEqual([
        `${FILE}: <div> p-6`,
      ])
    })

    it('reports a file that uses SECTION_RHYTHM with no site-table row', () => {
      const files = [
        { path: FILE, source: `<section className={SECTION_RHYTHM.band} data-rhythm="band" />` },
      ]
      expect(unpinnedFiles(files, [])).toEqual([
        `${FILE}: uses SECTION_RHYTHM without a site-table row`,
      ])
      expect(unpinnedFiles(files, [{ file: FILE, kind: 'band', count: 1 }])).toEqual([])
    })

    it('reports a route whose imports never reach a top site', () => {
      const tree: Record<string, string> = {
        'src/app/x/page.tsx': "import { Body } from './body'\nexport default Body",
        'src/app/x/body.tsx': '<main className="pt-8" />',
        'src/app/y/page.tsx': "import { Shell } from '@/components/layout/home-page-content'",
      }
      const read = (p: string) => tree[p] ?? readFileSync(join(process.cwd(), p), 'utf8')
      expect(importsOf('src/app/x/page.tsx', tree['src/app/x/page.tsx']!)).toEqual([])
      expect(reachesTop('src/app/x/page.tsx', read)).toBe(false)
      expect(reachesTop('src/app/y/page.tsx', read)).toBe(true)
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
      expect(rawTokens(FILE, '<div className="pt-8 pb-6 md:pt-9">')).toEqual([])
      expect(rawTokens(FILE, '<section className="pt-8">')).toEqual([])
      expect(rawTokens(FILE, '<main className={cn(SECTION_RHYTHM.top, "px-6")}>')).toEqual([])
    })

    it('passes an allowlisted inner padding at its site in its file only', () => {
      const allow = [
        { file: FILE, tag: 'div', classes: 'py-16 text-center', count: 1, reason: 'empty state' },
      ]
      expect(rawTokens(FILE, '<div className="py-16 text-center">', allow)).toEqual([])
      // A cn()-built site reads as the same class string, once (IN-03).
      expect(tagClasses(`<div className={cn('py-16', 'text-center')}>`)).toBe('py-16 text-center')
      expect(rawTokens(FILE, `<div className={cn('py-16', 'text-center')}>`, allow)).toEqual([])
      expect(rawTokens('src/app/other.tsx', '<div className="py-16 text-center">', allow)).toEqual([
        'src/app/other.tsx: py-16',
      ])
    })

    describe('an allowlisted token off its site is reported (WR-03)', () => {
      const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
      /** Appends `jsx` as a new top-level export of the real file. */
      const plant = (path: string, jsx: string) =>
        rawTokens(path, `${read(path)}\nexport const Planted = () => ${jsx}\n`)

      it('the real files are clean before planting', () => {
        expect(
          rawTokens(
            'src/app/blog/_components/blog-list.tsx',
            read('src/app/blog/_components/blog-list.tsx')
          )
        ).toEqual([])
        expect(rawTokens('src/app/about/page.tsx', read('src/app/about/page.tsx'))).toEqual([])
      })

      it('<section className="py-16"> in blog-list.tsx', () => {
        const path = 'src/app/blog/_components/blog-list.tsx'
        expect(plant(path, '<section className="py-16" />')).toContain(`${path}: py-16`)
      })

      it('<section className="pt-16 lg:pt-20"> in about/page.tsx', () => {
        const path = 'src/app/about/page.tsx'
        const hits = plant(path, '<section className="pt-16 lg:pt-20" />')
        expect(hits).toContain(`${path}: pt-16`)
        expect(hits).toContain(`${path}: lg:pt-20`)
      })

      it('the site class string on another tag', () => {
        const path = 'src/app/blog/_components/blog-list.tsx'
        expect(plant(path, '<section className="py-16 text-center" />')).toContain(`${path}: py-16`)
      })

      it('a second copy of the site', () => {
        const path = 'src/app/blog/_components/blog-list.tsx'
        expect(plant(path, '<div className="py-16 text-center" />')).toEqual([
          `${path}: allowlisted <div className="py-16 text-center"> x2, want 1`,
          `${path}: py-16`,
        ])
      })

      it('a cn()-built copy of the site is a second copy (IN-03)', () => {
        const path = 'src/app/blog/_components/blog-list.tsx'
        expect(plant(path, `<div className={cn('py-16', 'text-center')} />`)).toEqual([
          `${path}: allowlisted <div className="py-16 text-center"> x2, want 1`,
          `${path}: py-16`,
        ])
      })
    })

    it('reads variants the same way the guard does', () => {
      expect(splitVariants('lg:pt-32')).toEqual({ variants: ['lg'], utility: 'pt-32' })
    })
  })
})
