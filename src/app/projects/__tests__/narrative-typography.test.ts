// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard for A-7: case-study prose is one size and one measure (`max-w-prose`, ~65
 * characters a line). A bare `<p>` gets the base paragraph rule (0.875rem, which is
 * 12.25px on this site's 14px root) while list items inherit the 14px body size, so
 * every paragraph names `text-base` to match its sibling lists.
 *
 * A narrative renders its prose either as raw `<p>`/`<ul>` (read per file below) or
 * through the shared primitives in `src/components/projects/shared/narrative.tsx`
 * (`NarrativeParagraph`, `BulletList`, `HeadedList`), whose class strings are pinned
 * exactly. A narrative that imports the primitives may not also write raw `<p>`, `<ul>`,
 * `<ol>` or `<li>` (the primitives replace them), and every narrative must render at least
 * one paragraph and one list through a checked path.
 */
const PROJECTS = join(process.cwd(), 'src/app/projects')
const SHARED = join(process.cwd(), 'src/components/projects/shared/narrative.tsx')
const SHARED_IMPORT = "from '@/components/projects/shared/narrative'"
const files = readdirSync(PROJECTS, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => join(PROJECTS, d.name, '_components/NarrativeSections.tsx'))
  .filter((f) => {
    try {
      readFileSync(f)
      return true
    } catch {
      return false
    }
  })

describe('NarrativeSections typography', () => {
  it('finds the narrative files', () => {
    expect(files.length).toBe(14)
  })

  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    const name = f.slice(PROJECTS.length + 1)

    it(`${name}: bullet lists are not shrunk below body size`, () => {
      const bad = src.match(/<ul\b[^>]*list-inside[^>]*text-sm/g)
      expect(bad).toBeNull()
    })

    it(`${name}: paragraphs are body size, the same as the lists beside them`, () => {
      const tags = src.match(/<p\b[^>]*>/g) ?? []
      const small = tags.filter((t) => !/\btext-base\b/.test(t))
      expect(small).toEqual([])
    })

    it(`${name}: paragraphs and bullet lists cap their line length`, () => {
      const tags = src.match(/<p\b[^>]*>|<ul\b[^>]*list-inside[^>]*>/g) ?? []
      const uncapped = tags.filter((t) => !t.includes('max-w-prose'))
      expect(uncapped).toEqual([])
    })

    it(`${name}: paragraphs and lists render through a checked path`, () => {
      const shared = src.includes(SHARED_IMPORT)
      const paragraphs =
        (src.match(/<p\b/g) ?? []).length +
        (shared ? (src.match(/<NarrativeParagraph\b/g) ?? []).length : 0)
      const lists =
        (src.match(/<ul\b[^>]*list-inside/g) ?? []).length +
        (shared ? (src.match(/<(?:BulletList|HeadedList)\b/g) ?? []).length : 0)
      expect(paragraphs).toBeGreaterThan(0)
      expect(lists).toBeGreaterThan(0)
      if (shared) expect(src.match(/<(?:p|ul|ol|li)\b[^>]*>/g)).toBeNull()
    })
  }
})

describe('shared narrative primitives typography', () => {
  const src = readFileSync(SHARED, 'utf8')
  const literals = (code: string) => [...code.matchAll(/'([^']*)'/g)].map((m) => m[1] as string)
  const constant = (name: string) => {
    const m = new RegExp(`const ${name} = \\{([\\s\\S]*?)\\} as const`).exec(src)
    if (!m) throw new Error(`${name} not found in ${SHARED}`)
    // Entry values only (`key: '…'`), so an apostrophe in a doc comment is never read. Every
    // key must parse as a one-line single-quoted value: a template literal, a wrapped value
    // or a trailing comment would otherwise be dropped and slip past the pin.
    const body = (m[1] as string).replace(/\/\*[\s\S]*?\*\//g, '')
    const keys = body.match(/^\s*\w+\s*:/gm) ?? []
    const values = [...body.matchAll(/^\s*\w+: '([^']*)',?$/gm)].map((e) => e[1] as string)
    expect(values, `${name}: every entry must be a one-line single-quoted literal`).toHaveLength(
      keys.length
    )
    return values
  }

  // Every narrative but sales-enablement renders through the primitives: its rewrite would
  // drop the `<h3>`/`space-y-3` markup that is the only "3" its page copy's "within 3 months"
  // is matched against (the write-up says "within 90 days"), so it waits on that copy.
  it('exactly the adopted narratives import the shared primitives', () => {
    const adopters = files
      .filter((f) => readFileSync(f, 'utf8').includes(SHARED_IMPORT))
      .map((f) => f.slice(PROJECTS.length + 1).split('/')[0])
      .sort()
    expect(adopters).toEqual([
      'cac-unit-economics',
      'churn-retention',
      'commission-optimization',
      'customer-lifetime-value',
      'deal-funnel',
      'forecast-pipeline-intelligence',
      'lead-attribution',
      'multi-channel-attribution',
      'partner-performance',
      'partnership-program-implementation',
      'quota-territory-management',
      'revenue-kpi',
      'revenue-operations-center',
    ])
  })

  it('NarrativeParagraph is the only <p>, at body size and prose measure (exact classes)', () => {
    const tags = src.match(/<p\b[^>]*>/g) ?? []
    expect(tags).toHaveLength(1)
    expect(literals(tags[0] as string)).toEqual([
      'max-w-prose text-base mt-4',
      'max-w-prose text-base',
    ])
  })

  it('BulletList is the only <ul> and reads BULLET_LIST_CLASSES (exact classes)', () => {
    expect(src.match(/<ul\b[^>]*>/g)).toEqual(['<ul className={BULLET_LIST_CLASSES[variant]}>'])
    expect(constant('BULLET_LIST_CLASSES')).toEqual([
      'max-w-prose list-disc list-inside space-y-1',
      'max-w-prose list-disc list-inside space-y-1 text-muted-foreground',
      'max-w-prose list-disc list-inside space-y-2',
      'max-w-prose list-disc list-inside space-y-2 ml-4',
    ])
    for (const value of constant('BULLET_LIST_CLASSES')) {
      expect(value).toContain('max-w-prose')
      expect(value).not.toMatch(/\btext-(?:xs|sm)\b/)
    }
  })

  it('HeadedList renders its items through BulletList, not a raw list', () => {
    expect(src).toContain('<BulletList variant={list} items={items} />')
  })
})

describe('shared project primitives boundaries', () => {
  const SHARED_DIR = join(process.cwd(), 'src/components/projects/shared')
  const PRIMITIVES = ['narrative', 'data-table', 'metric-rows-card']
  const importers = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const full = join(dir, d.name)
      if (d.isDirectory()) return d.name === '__tests__' ? [] : importers(full)
      if (!/\.tsx?$/.test(d.name)) return []
      const code = readFileSync(full, 'utf8')
      return PRIMITIVES.some((p) => code.includes(`from '@/components/projects/shared/${p}'`))
        ? [full]
        : []
    })

  // BulletList and DataTable map arrays into keyed children. Rendered from a Server
  // Component those keys would enter the RSC payload, so every importer is a client module.
  it('every importer of the keyed primitives is a client module', () => {
    const found = importers(join(process.cwd(), 'src'))
    expect(found.length).toBeGreaterThan(0)
    const server = found.filter((f) => !readFileSync(f, 'utf8').startsWith("'use client'"))
    expect(server).toEqual([])
  })

  it('the primitives carry no client directive of their own', () => {
    for (const p of PRIMITIVES) {
      expect(readFileSync(join(SHARED_DIR, `${p}.tsx`), 'utf8')).not.toMatch(/^'use client'/)
    }
  })

  // MetricRowsCard repeats FeatureCard's chrome on purpose (FeatureCard stays untouched).
  it('MetricRowsCard and FeatureCard share one chrome string', () => {
    const chrome = 'bg-muted/50 rounded-xl p-6 border border-border'
    expect(readFileSync(join(SHARED_DIR, 'metric-rows-card.tsx'), 'utf8')).toContain(`"${chrome}"`)
    expect(readFileSync(join(SHARED_DIR, 'feature-card.tsx'), 'utf8')).toContain(`'${chrome}'`)
  })
})
