// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { jsxAttributes, openingTags, scannedSources, stripComments } from './source-scan'

// PERF-02: prefetching /resume makes React preload its print-font CSS on the current page,
// which nothing there uses. Every Link to /resume must opt out of prefetching.

const RESUME_HREF = /^(?:"\/resume"|\{\s*(?:'\/resume'|"\/resume"|`\/resume`)\s*\})$|^'\/resume'$/
const QUOTED_RESUME = /(['"`])\/resume\1/

const PINNED_LITERAL_FILES: Record<string, 'link' | 'nav-data' | 'metadata'> = {
  'src/components/layout/home-page-content.tsx': 'link',
  'src/components/about/personal-info.tsx': 'link',
  'src/app/resume/view/resume-view-client.tsx': 'link',
  'src/lib/site.ts': 'nav-data',
  'src/components/layout/footer.tsx': 'nav-data',
  'src/app/resume/page.tsx': 'metadata',
}
const PINNED_LINK_COUNTS: Record<string, number> = {
  'src/components/layout/home-page-content.tsx': 2,
  'src/components/about/personal-info.tsx': 1,
  'src/app/resume/view/resume-view-client.tsx': 1,
}
const NAVCONFIG_IMPORTERS: Record<string, 'consumer' | 'no-link'> = {
  'src/components/layout/navbar.tsx': 'consumer',
  'src/components/seo/json-ld/navigation-json-ld.tsx': 'no-link',
}

function resumeLinks(source: string): string[] {
  return openingTags(stripComments(source), 'Link').filter((tag) => {
    const href = jsxAttributes(tag).get('href')
    return href !== undefined && RESUME_HREF.test(href.trim())
  })
}

function literalLinkProblems(file: string, source: string): string[] {
  return resumeLinks(source)
    .filter((tag) => jsxAttributes(tag).get('prefetch') !== '{false}')
    .map((tag) => `${file}: /resume Link without prefetch={false}: ${tag.slice(0, 80)}`)
}

function resumeLiteralFiles(files: Array<{ path: string; source: string }>): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const { path, source } of files) {
    if (!QUOTED_RESUME.test(stripComments(source))) continue
    seen.add(path)
    if (!(path in PINNED_LITERAL_FILES)) problems.push(`${path}: quoted '/resume' literal, pin it`)
  }
  for (const path of Object.keys(PINNED_LITERAL_FILES)) {
    if (!seen.has(path)) problems.push(`${path}: pinned but has no /resume literal (stale)`)
  }
  return problems
}

function navDataProblems(file: string, source: string): string[] {
  const problems: string[] = []
  const re = /\{[^{}]*href:\s*['"]\/resume['"][^{}]*\}/g
  for (const m of stripComments(source).matchAll(re)) {
    if (!/prefetch:\s*false/.test(m[0]))
      problems.push(`${file}: nav entry without prefetch: false: ${m[0]}`)
  }
  return problems
}

function consumerProblems(files: Array<{ path: string; source: string }>): string[] {
  const problems: string[] = []
  for (const { path, source } of files) {
    const src = stripComments(source)
    if (/import\s*\{[^}]*\bnavConfig\b[^}]*\}\s*from/.test(src) && !(path in NAVCONFIG_IMPORTERS)) {
      problems.push(`${path}: imports navConfig, pin it`)
    }
    if (path === 'src/components/layout/navbar.tsx') {
      const tags = openingTags(src, 'Link').filter((t) =>
        /item\.href/.test(jsxAttributes(t).get('href') ?? '')
      )
      if (tags.length !== 2)
        problems.push(`${path}: expected 2 item.href Links, found ${tags.length}`)
      for (const t of tags) {
        if (jsxAttributes(t).get('prefetch') !== '{item.prefetch}')
          problems.push(`${path}: Link without prefetch={item.prefetch}`)
      }
    }
    if (path === 'src/components/layout/footer.tsx') {
      const tags = openingTags(src, 'Link').filter(
        (t) => jsxAttributes(t).get('href') === '{link.href}'
      )
      if (tags.length !== 1)
        problems.push(`${path}: expected 1 link.href Link, found ${tags.length}`)
      for (const t of tags) {
        if (jsxAttributes(t).get('prefetch') !== '{link.prefetch}')
          problems.push(`${path}: Link without prefetch={link.prefetch}`)
      }
    }
    if (NAVCONFIG_IMPORTERS[path] === 'no-link' && openingTags(src, 'Link').length > 0) {
      problems.push(`${path}: pinned as link-free but renders a Link`)
    }
  }
  return problems
}

const files = scannedSources()

describe('/resume Links never prefetch (PERF-02)', () => {
  it('every literal /resume Link has prefetch={false}', () => {
    expect(files.flatMap((f) => literalLinkProblems(f.path, f.source))).toEqual([])
  })

  it('pins the literal Link count per file', () => {
    for (const [path, count] of Object.entries(PINNED_LINK_COUNTS)) {
      const f = files.find((x) => x.path === path)
      expect(f, path).toBeDefined()
      expect(resumeLinks(f?.source ?? '').length, path).toBe(count)
    }
  })

  it('every file with a quoted /resume literal is pinned by kind', () => {
    expect(resumeLiteralFiles(files)).toEqual([])
  })

  it('nav-data entries for /resume carry prefetch: false', () => {
    const navFiles = files.filter((f) => PINNED_LITERAL_FILES[f.path] === 'nav-data')
    expect(navFiles.length).toBe(2)
    expect(navFiles.flatMap((f) => navDataProblems(f.path, f.source))).toEqual([])
  })

  it('nav-data consumers pass the prefetch prop', () => {
    expect(consumerProblems(files)).toEqual([])
  })
})

describe('seeded negatives', () => {
  const link = (attrs: string) => `<Link href="/resume" ${attrs}>x</Link>`
  it('reports a literal Link without prefetch', () => {
    expect(literalLinkProblems('f.tsx', link(''))).toHaveLength(1)
  })
  it('reports prefetch={true}', () => {
    expect(literalLinkProblems('f.tsx', link('prefetch={true}'))).toHaveLength(1)
  })
  it('reports a bare prefetch', () => {
    expect(literalLinkProblems('f.tsx', link('prefetch'))).toHaveLength(1)
  })
  it('reports prefetch={undefined}', () => {
    expect(literalLinkProblems('f.tsx', link('prefetch={undefined}'))).toHaveLength(1)
  })
  it('reports a nav entry without prefetch', () => {
    expect(
      navDataProblems('f.ts', "const n = [{ title: 'Resume', href: '/resume' }]")
    ).toHaveLength(1)
  })
  it('reports a navbar-style Link without prefetch', () => {
    expect(
      consumerProblems([
        {
          path: 'src/components/layout/navbar.tsx',
          source:
            'import { navConfig } from "@/lib/site"\n<Link href={item.href}>a</Link><Link href={item.href}>b</Link>',
        },
      ]).length
    ).toBeGreaterThan(0)
  })
  it('reports an unpinned file with a /resume literal', () => {
    const problems = resumeLiteralFiles([{ path: 'src/x.tsx', source: "const a = '/resume'" }])
    expect(problems.some((p) => p.includes('src/x.tsx') && p.includes('pin it'))).toBe(true)
  })
  it('reports a clean positive control as clean', () => {
    expect(literalLinkProblems('f.tsx', link('prefetch={false}'))).toEqual([])
  })
})
