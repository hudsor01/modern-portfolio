// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { filesUnder } from '@/lib/__tests__/source-scan'
import { PROJECT_SLUGS_ON_DISK } from '../../../../e2e/_helpers/project-slugs'

const PROJECTS_DIR = join(process.cwd(), 'src/app/projects')

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

function firstGenMetaTitle(pageSrc: string): string | null {
  const start = pageSrc.indexOf('genMeta({')
  if (start === -1) return null
  const m = /title:\s*'((?:[^'\\]|\\.)*)'/.exec(pageSrc.slice(start))
  return m ? (m[1] as string) : null
}

function ogWiringErrors(slug: string, pageSrc: string, jsonLdSrc: string): string[] {
  const errors: string[] = []
  if (count(pageSrc, `ogProject: '${slug}'`) !== 1) {
    errors.push(`page.tsx must contain exactly one ogProject: '${slug}'`)
  }
  if (!jsonLdSrc.includes('ogImageUrl(')) errors.push('ProjectJsonLd file must call ogImageUrl(')
  if (!jsonLdSrc.includes(`project: '${slug}'`)) {
    errors.push(`ProjectJsonLd file must pass project: '${slug}'`)
  }
  const title = firstGenMetaTitle(pageSrc)
  if (title === null) errors.push('page.tsx has no genMeta title literal')
  else {
    // Compare the title inside the ogImageUrl({ ... }) call itself. A plain
    // "file contains title: '…'" check passed trivially when the JSON-LD sits in
    // page.tsx next to genMeta, which let the two card URLs drift apart.
    const at = jsonLdSrc.indexOf('ogImageUrl(')
    const m = at === -1 ? null : /title:\s*'((?:[^'\\]|\\.)*)'/.exec(jsonLdSrc.slice(at))
    if (!m || m[1] !== title) {
      errors.push(`ogImageUrl title must equal the genMeta title '${title}'`)
    }
  }
  return errors
}

describe('og wiring detector', () => {
  const page = "genMeta({ title: 'My Title', ogProject: 'x', ogType: 'article' })"
  const jsonLd = "ogImageUrl({ title: 'My Title', project: 'x' })"
  it('accepts a conforming pair', () => {
    expect(ogWiringErrors('x', page, jsonLd)).toEqual([])
  })
  it('rejects a page without ogProject', () => {
    expect(
      ogWiringErrors('x', page.replace(", ogProject: 'x'", ''), jsonLd).length
    ).toBeGreaterThan(0)
  })
  it('rejects a JSON-LD file without project:', () => {
    expect(ogWiringErrors('x', page, "ogImageUrl({ title: 'My Title' })").length).toBeGreaterThan(0)
  })
  it('rejects a stale ogImageUrl title even when the genMeta title is in the same file', () => {
    const both =
      "genMeta({ title: 'New', ogProject: 'x' }) ogImageUrl({ title: 'Old', project: 'x' })"
    expect(ogWiringErrors('x', both, both).length).toBeGreaterThan(0)
  })
  it('rejects a duplicated ogProject and a mismatched title', () => {
    expect(ogWiringErrors('x', `${page} ogProject: 'x'`, jsonLd).length).toBeGreaterThan(0)
    expect(
      ogWiringErrors('x', page, "ogImageUrl({ title: 'Other', project: 'x' })").length
    ).toBeGreaterThan(0)
  })
})

describe('og wiring (non-vacuity)', () => {
  it('discovers exactly 14 project slug dirs', () => {
    expect(PROJECT_SLUGS_ON_DISK).toHaveLength(14)
  })
})

for (const slug of PROJECT_SLUGS_ON_DISK) {
  describe(`og wiring: ${slug}`, () => {
    it('page and JSON-LD use the generated project card', () => {
      const dir = join(PROJECTS_DIR, slug)
      const pageSrc = readFileSync(join(dir, 'page.tsx'), 'utf8')
      const holders = filesUnder(dir, /\.tsx$/, (name) => name === '__tests__').filter((f) =>
        readFileSync(f, 'utf8').includes('<ProjectJsonLd')
      )
      expect(holders, `${slug}: exactly one file with <ProjectJsonLd`).toHaveLength(1)
      const jsonLdSrc = readFileSync(holders[0] as string, 'utf8')
      expect(ogWiringErrors(slug, pageSrc, jsonLdSrc).join('\n')).toBe('')
    })
  })
}

describe('generic [slug] page', () => {
  it('generic [slug] page uses the generated card', () => {
    const src = readFileSync(join(PROJECTS_DIR, '[slug]/page.tsx'), 'utf8')
    expect(src).toContain('project: slug')
    expect(src).not.toContain('safeFeaturedImageUrl')
  })
})
