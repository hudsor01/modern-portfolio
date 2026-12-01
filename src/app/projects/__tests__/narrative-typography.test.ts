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
 * exactly. Every narrative must reach paragraphs and lists through one of the two, so
 * moving markup into the shared file can never leave a file unchecked.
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
    expect(files.length).toBeGreaterThanOrEqual(12)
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
    })
  }
})

describe('shared narrative primitives typography', () => {
  const src = readFileSync(SHARED, 'utf8')
  const literals = (code: string) => [...code.matchAll(/'([^']*)'/g)].map((m) => m[1] as string)
  const constant = (name: string) => {
    const m = new RegExp(`const ${name} = \\{([\\s\\S]*?)\\} as const`).exec(src)
    if (!m) throw new Error(`${name} not found in ${SHARED}`)
    // Entry values only (`key: '…'`), so an apostrophe in a doc comment is never read.
    return [...(m[1] as string).matchAll(/^\s*\w+: '([^']*)',?$/gm)].map((e) => e[1] as string)
  }

  it('the shared file is imported by at least one narrative', () => {
    expect(
      files.filter((f) => readFileSync(f, 'utf8').includes(SHARED_IMPORT)).length
    ).toBeGreaterThan(0)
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
  })

  it('HeadedList renders its items through BulletList, not a raw list', () => {
    expect(src).toContain('<BulletList variant={list} items={items} />')
  })
})
