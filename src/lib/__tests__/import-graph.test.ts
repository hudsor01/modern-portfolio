// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { sourceFiles } from './_import-graph'

describe('sourceFiles', () => {
  it('walks nested directories and returns repo-relative .ts/.tsx paths', () => {
    const files = sourceFiles('src/lib')
    expect(files).toContain('src/lib/schemas.ts')
    expect(files).toContain('src/lib/rate-limiter/store.ts')
    expect(files.every((f) => /^src\/lib\/.+\.tsx?$/.test(f))).toBe(true)
  })

  it('leaves out __tests__ directories and *.test files', () => {
    const files = sourceFiles('src')
    expect(files.length).toBeGreaterThan(100)
    expect(files.filter((f) => /__tests__\/|\.test\.tsx?$/.test(f))).toEqual([])
  })
})
