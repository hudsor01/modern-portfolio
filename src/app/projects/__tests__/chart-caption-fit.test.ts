// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stripComments } from '../../../lib/__tests__/source-scan'

/**
 * A caption (`text-center italic`) rendered inside a fixed-height chart box must
 * take space inside that box: root is `flex flex-col`, the ResponsiveContainer sits
 * in a `min-h-0 flex-1` wrapper, the caption follows it. A bare `h-full w-full`
 * root lets the caption overflow the box (clipped by ChartContainer, or over the
 * Card border).
 */
const PROJECTS = join(process.cwd(), 'src/app/projects')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === '__tests__') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (p.endsWith('.tsx')) out.push(p)
  }
  return out
}

const CAPTION = /text-center italic/

/** Problems with a captioned chart component's layout, empty when it is fine. */
function captionFitProblems(src: string): string[] {
  const code = stripComments(src)
  if (!CAPTION.test(code)) return []
  const problems: string[] = []
  const ret = code.slice(code.search(/return \(\s*<div/))
  const rootTag = /<div\b[^>]*>/.exec(ret)?.[0] ?? ''
  if (!/\bflex\b/.test(rootTag) || !/\bflex-col\b/.test(rootTag)) {
    problems.push('root lacks flex + flex-col')
  }
  const wrapper = /<div\b[^>]*>\s*<ResponsiveContainer/.exec(ret)?.[0] ?? ''
  if (!/\bmin-h-0\b/.test(wrapper) || !/\bflex-1\b/.test(wrapper)) {
    problems.push('ResponsiveContainer not inside a min-h-0 flex-1 wrapper')
  }
  return problems
}

describe('captionFitProblems detector', () => {
  const good = `return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%"></ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">x</p>
    </div>
  )`
  it('accepts the flex-col + min-h-0 flex-1 pattern', () => {
    expect(captionFitProblems(good)).toEqual([])
  })
  it('flags an h-full w-full root with a caption', () => {
    const bad = good.replace('flex h-full w-full flex-col', 'h-full w-full')
    expect(captionFitProblems(bad)).toContain('root lacks flex + flex-col')
  })
  it('flags a missing min-h-0 wrapper', () => {
    const bad = good.replace('<div className="min-h-0 flex-1">', '<div>')
    expect(captionFitProblems(bad)).toContain(
      'ResponsiveContainer not inside a min-h-0 flex-1 wrapper'
    )
  })
  it('ignores files without a caption', () => {
    expect(captionFitProblems('return (<div className="h-full w-full"></div>)')).toEqual([])
  })
})

describe('project chart captions fit their chart box', () => {
  const files = walk(PROJECTS).filter((f) => CAPTION.test(readFileSync(f, 'utf8')))
  it('finds the captioned charts', () => {
    expect(files.length).toBeGreaterThanOrEqual(19)
  })
  for (const f of files) {
    it(relative(PROJECTS, f), () => {
      expect(captionFitProblems(readFileSync(f, 'utf8'))).toEqual([])
    })
  }
})
