// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { RESUME_PDF_PATH } from '@/lib/resume-pdf'
import { jsxAttributes, openingTags, scannedSources, stripComments } from './source-scan'

// PERF-02: prefetching /resume makes React preload its print-font CSS on the current page,
// which nothing there uses. Every Link to /resume must opt out of prefetching.

// A string naming the /resume page: bare, with a trailing slash, or with a ? or # suffix. A
// template literal may also continue with an interpolation. /resume/view and the PDF path are
// other routes and do not match.
const QUOTED_RESUME = /(['"`])\/resume\/?(?:[?#][^'"`]*|\$\{[^'"`]*)?\1/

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

/** Local names the file gives next/link's default export (`Link` when it is not renamed). */
function linkNames(src: string): string[] {
  const names = new Set(['Link'])
  const fromLink = /import\s+([^;]*?)\s+from\s+['"]next\/link['"]/g
  for (const m of src.matchAll(fromLink)) {
    const clause = m[1]!
    const def = /^(\w+)\s*(?:,|$)/.exec(clause.trim())
    if (def) names.add(def[1]!)
    const named = /\bdefault\s+as\s+(\w+)/.exec(clause)
    if (named) names.add(named[1]!)
  }
  return [...names]
}

function resumeLinks(source: string): string[] {
  const src = stripComments(source)
  return linkNames(src)
    .flatMap((name) => openingTags(src, name))
    .filter((tag) => {
      const href = jsxAttributes(tag).get('href')
      return href !== undefined && QUOTED_RESUME.test(href)
    })
}

/** `router.prefetch('/resume…')` and `useRouter().prefetch(…)` are forbidden outright. */
function prefetchCallProblems(file: string, source: string): string[] {
  const problems: string[] = []
  for (const m of stripComments(source).matchAll(/\bprefetch\s*\(([^)]*)\)/g)) {
    if (QUOTED_RESUME.test(m[1]!)) problems.push(`${file}: prefetch call for /resume: ${m[0]}`)
  }
  return problems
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

  it('no file prefetches /resume programmatically', () => {
    expect(files.flatMap((f) => prefetchCallProblems(f.path, f.source))).toEqual([])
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
  it.each([
    ['a # suffix', '<Link href="/resume#print">x</Link>'],
    ['a ? suffix', '<Link href="/resume?download=1">x</Link>'],
    ['a trailing slash', '<Link href="/resume/">x</Link>'],
    ['a braced literal with a suffix', "<Link href={'/resume#a'}>x</Link>"],
    ['a template literal', '<Link href={`/resume`}>x</Link>'],
    ['a template literal with an interpolation', `<Link href={\`/resume\${q}\`}>x</Link>`],
    ['an object href', "<Link href={{ pathname: '/resume' }}>x</Link>"],
    [
      'an object href with a query',
      "<Link href={{ pathname: '/resume', query: { a: 1 } }}>x</Link>",
    ],
    ['a ternary href', "<Link href={ok ? '/resume' : '/'}>x</Link>"],
    [
      'a renamed import',
      'import NextLink from \'next/link\'\n<NextLink href="/resume">x</NextLink>',
    ],
    [
      'a default-as import',
      'import { default as L2 } from \'next/link\'\n<L2 href="/resume">x</L2>',
    ],
  ])('reports %s without prefetch', (_name, src) => {
    expect(literalLinkProblems('f.tsx', src)).toHaveLength(1)
  })
  it('accepts the broadened forms once prefetch={false}', () => {
    expect(
      literalLinkProblems(
        'f.tsx',
        "import NextLink from 'next/link'\n<NextLink href={{ pathname: '/resume' }} prefetch={false}>x</NextLink>"
      )
    ).toEqual([])
  })
  it.each([
    "router.prefetch('/resume')",
    'router.prefetch(`/resume`)',
    "useRouter().prefetch('/resume#top')",
  ])('reports %s', (call) => {
    expect(prefetchCallProblems('f.tsx', call)).toHaveLength(1)
  })
  it('does not flag /resume/view, the PDF path or an unrelated prefetch', () => {
    const other = [
      '<Link href="/resume/view">x</Link>',
      `<Link href="${RESUME_PDF_PATH}">x</Link>`,
      "<Link href={{ pathname: '/resume/view' }}>x</Link>",
      "router.prefetch('/resume/view')",
      "router.prefetch('/contact')",
    ].join('\n')
    expect(literalLinkProblems('f.tsx', other)).toEqual([])
    expect(prefetchCallProblems('f.tsx', other)).toEqual([])
    expect(
      resumeLiteralFiles([{ path: 'src/x.tsx', source: "const a = '/resume/view'" }]).some((p) =>
        p.includes('src/x.tsx')
      )
    ).toBe(false)
  })
  it('reports a clean positive control as clean', () => {
    expect(literalLinkProblems('f.tsx', link('prefetch={false}'))).toEqual([])
  })
})
