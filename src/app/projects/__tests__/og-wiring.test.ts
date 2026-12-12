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

/** Text of the `genMeta({ ... })` call, from its opening brace to the matching close. */
function genMetaCall(pageSrc: string): string | null {
  const start = pageSrc.indexOf('genMeta({')
  if (start === -1) return null
  let depth = 0
  for (let i = start + 'genMeta('.length; i < pageSrc.length; i++) {
    const ch = pageSrc[i]
    if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return pageSrc.slice(start, i + 1)
  }
  return null
}

/** Text of each `ogImageUrl({ ... })` call (the argument object, no nested braces). */
function ogImageUrlCalls(src: string): string[] {
  return [...src.matchAll(/ogImageUrl\(\s*(\{[^}]*\})\s*\)/g)].map((m) => m[1] as string)
}

function ogWiringErrors(slug: string, pageSrc: string, jsonLdSrc: string): string[] {
  const errors: string[] = []
  if (count(pageSrc, `ogProject: '${slug}'`) !== 1) {
    errors.push(`page.tsx must contain exactly one ogProject: '${slug}'`)
  }
  const calls = ogImageUrlCalls(jsonLdSrc)
  if (count(jsonLdSrc, `ogImageUrl({ project: '${slug}' })`) !== 1) {
    errors.push(`ProjectJsonLd file must contain exactly one ogImageUrl({ project: '${slug}' })`)
  }
  if (calls.length !== count(jsonLdSrc, 'ogImageUrl(')) {
    errors.push('every ogImageUrl( call must take a plain object literal')
  }
  for (const call of calls) {
    if (/\b(?:title|subtitle|category):/.test(call)) {
      errors.push(`ogImageUrl takes a key only, found ${call}`)
    }
  }
  const meta = genMetaCall(pageSrc)
  if (meta === null) errors.push('page.tsx has no genMeta({ ... }) call')
  else if (/\bsubtitle:/.test(meta)) errors.push('genMeta must not pass subtitle:')
  return errors
}

describe('og wiring detector', () => {
  const page = "genMeta({ title: 'My Title', ogProject: 'x', ogType: 'article' })"
  const jsonLd = "ogImageUrl({ project: 'x' })"
  it('accepts a conforming pair', () => {
    expect(ogWiringErrors('x', page, jsonLd)).toEqual([])
  })
  it('rejects a page without ogProject', () => {
    expect(
      ogWiringErrors('x', page.replace(", ogProject: 'x'", ''), jsonLd).length
    ).toBeGreaterThan(0)
  })
  it('rejects a JSON-LD call with free text', () => {
    expect(
      ogWiringErrors('x', page, "ogImageUrl({ title: 'My Title', project: 'x' })").length
    ).toBeGreaterThan(0)
    expect(
      ogWiringErrors('x', page, "ogImageUrl({ project: 'x', category: 'c' })").length
    ).toBeGreaterThan(0)
  })
  it('rejects a wrong slug and a missing call', () => {
    expect(ogWiringErrors('x', page, "ogImageUrl({ project: 'y' })").length).toBeGreaterThan(0)
    expect(ogWiringErrors('x', page, 'nothing').length).toBeGreaterThan(0)
  })
  it('rejects a genMeta subtitle', () => {
    const withSubtitle = "genMeta({ title: 'T', subtitle: 'S', ogProject: 'x' })"
    expect(ogWiringErrors('x', withSubtitle, jsonLd).length).toBeGreaterThan(0)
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
