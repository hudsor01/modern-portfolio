// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { scannedSources, stripComments } from './source-scan'

/** Fabricated engagement in a seed source: invented randomness, view/interaction rows, non-zero counters. */
function fabricationHits(source: string): string[] {
  const code = stripComments(source)
  const hits: string[] = []
  if (/\bMath\.random\b/.test(code)) hits.push('Math.random')
  for (const m of code.matchAll(/\.insert\(\s*(postViews|postInteractions)\s*\)/g)) {
    hits.push(`insert ${m[1]}`)
  }
  for (const m of code.matchAll(
    /\b(viewCount|likeCount|shareCount|commentCount)\s*:(?!\s*0\s*[,}\n])/g
  )) {
    hits.push(`engagement ${m[1]}`)
  }
  return hits
}

describe('seed fabricates no engagement (D-05)', () => {
  it.each([
    [
      'randomised views',
      'viewCount: Math.floor(Math.random() * 1000)',
      ['Math.random', 'engagement viewCount'],
    ],
    ['view rows', 'await db.insert(postViews).values({})', ['insert postViews']],
    [
      'interaction rows',
      'await db.insert( postInteractions ).values({})',
      ['insert postInteractions'],
    ],
    ['a variable counter', 'shareCount: n,', ['engagement shareCount']],
  ])('flags %s', (_label, source, expected) => {
    expect(fabricationHits(source)).toEqual(expected)
  })

  it.each([
    ['zero like count', 'likeCount: 0,'],
    ['zero comment count at object end', 'commentCount: 0 }'],
    ['a sum read', 'sum(blogPosts.viewCount)'],
    ['a totals update', '.set({ totalViews })'],
    ['a commented random', '// Math.random() was here\nconst a = 1'],
  ])('passes %s', (_label, source) => {
    expect(fabricationHits(source)).toEqual([])
  })

  it('scans the seed and the seed route, and finds no hits', () => {
    const sources = scannedSources(['drizzle', 'src/app/api/seed'])
    const paths = sources.map((f) => f.path)
    expect(paths).toContain('drizzle/seed.ts')
    expect(paths).toContain('src/app/api/seed/route.ts')
    const offenders = sources.flatMap(({ path, source }) =>
      fabricationHits(source).map((hit) => `${path}: ${hit}`)
    )
    expect(offenders).toEqual([])
  })

  it('has no view or interaction row writer anywhere in src, scripts or drizzle', () => {
    const offenders = scannedSources(['src', 'scripts', 'drizzle']).flatMap(({ path, source }) =>
      fabricationHits(source)
        .filter((hit) => hit.startsWith('insert '))
        .map((hit) => `${path}: ${hit}`)
    )
    expect(offenders).toEqual([])
  })
})
