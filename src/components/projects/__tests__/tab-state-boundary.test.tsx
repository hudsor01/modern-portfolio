// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { prerender } from 'react-dom/static'
import { describe, expect, it } from 'vitest'
import { stripComments } from '@/lib/__tests__/source-scan'
import { TabStateBoundary } from '../tab-state-boundary'

/**
 * Project pages prerender with `force-static`, where `?tab=` reads as empty, so
 * anything that depends on the active tab must be browser-rendered or it hydrates
 * against the wrong tab (React #418). TabStateBoundary is that browser-only
 * Suspense boundary; these tests pin its server and browser behaviour and that
 * every tab consumer renders tab-dependent output inside one.
 */

const tree = (
  <main>
    <TabStateBoundary fallback={<p>fallback</p>}>
      <p>content</p>
    </TabStateBoundary>
  </main>
)

describe('TabStateBoundary', () => {
  it('prerenders only the fallback, as a client-rendered boundary with no error digest', async () => {
    const errors: unknown[] = []
    const { prelude } = await prerender(tree, { onError: (e) => void errors.push(e) })
    const html = await new Response(prelude).text()

    expect(html).toContain('<p>fallback</p>')
    expect(html).not.toContain('content')
    // `<!--$!-->` marks a boundary the browser renders; an empty digest means the
    // browser renders it without reporting a recoverable error.
    expect(html).toMatch(/<!--\$!--><template data-dgst=""/)
    expect(errors).toEqual([])
  })

  it('renders the children in the browser', () => {
    render(tree)
    expect(screen.getByText('content')).toBeTruthy()
    expect(screen.queryByText('fallback')).toBeNull()
  })
})

const ROOT = process.cwd()
const PROJECTS_DIR = join(ROOT, 'src/app/projects')

/** [start, end) spans of every `<TabStateBoundary …>…</TabStateBoundary>` in `src`. */
function boundarySpans(src: string): Array<[number, number]> {
  const spans: Array<[number, number]> = []
  for (const m of src.matchAll(/<TabStateBoundary\b/g)) {
    const end = src.indexOf('</TabStateBoundary>', m.index)
    if (end === -1) throw new Error('unclosed <TabStateBoundary>')
    spans.push([m.index, end])
  }
  return spans
}

const inside = (spans: Array<[number, number]>, at: number) =>
  spans.some(([start, end]) => at > start && at < end)

const consumers = readdirSync(PROJECTS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => {
    const dir = join(PROJECTS_DIR, d.name, '_components')
    try {
      return readdirSync(dir).map((f) => join(dir, f))
    } catch {
      return []
    }
  })
  .filter((f) => /\.tsx?$/.test(f))
  .filter((f) => /\buseTabQueryState\(/.test(stripComments(readFileSync(f, 'utf8'))))
  .sort()

describe('useTabQueryState consumers', () => {
  it('finds the six tab pages', () => {
    expect(consumers.map((f) => f.slice(PROJECTS_DIR.length + 1).split('/')[0])).toEqual([
      'cac-unit-economics',
      'commission-optimization',
      'customer-lifetime-value',
      'multi-channel-attribution',
      'partner-performance',
      'revenue-operations-center',
    ])
  })

  it.each(consumers.map((f) => [f.slice(ROOT.length + 1), f]))(
    '%s reads activeTab only inside a TabStateBoundary',
    (_name, file) => {
      const src = stripComments(readFileSync(file, 'utf8'))
      const spans = boundarySpans(src)
      expect(spans.length, 'no <TabStateBoundary> around the tab content').toBeGreaterThan(0)

      const reads = [...src.matchAll(/\bactiveTab\b/g)].map((m) => m.index)
      // The first `activeTab` is the destructuring of useTabQueryState's result.
      const destructuring = /const \{[^}]*\bactiveTab\b[^}]*\} = useTabQueryState\(/.exec(src)
      expect(destructuring, 'activeTab is not destructured from useTabQueryState').not.toBeNull()
      const uses = reads.filter(
        (at) =>
          !(
            destructuring &&
            at > destructuring.index &&
            at < destructuring.index + destructuring[0].length
          )
      )
      expect(uses.length).toBeGreaterThan(0)
      for (const at of uses) {
        const line = src.slice(0, at).split('\n').length
        expect(inside(spans, at), `activeTab read outside a TabStateBoundary at line ${line}`).toBe(
          true
        )
      }

      // The tab buttons' pressed state reaches the DOM only through ProjectPageLayout:
      // activeTimeframe appears in the destructuring and in `activeTimeframe={activeTimeframe}`.
      const timeframeUses = [...src.matchAll(/\bactiveTimeframe\b/g)].length
      expect(src).toMatch(/\bactiveTimeframe=\{activeTimeframe\}/)
      expect(timeframeUses).toBe(3)
    }
  )

  it('ProjectPageLayout renders the pressed tab button inside a TabStateBoundary', () => {
    const src = stripComments(
      readFileSync(join(ROOT, 'src/components/projects/project-page-layout.tsx'), 'utf8')
    )
    const spans = boundarySpans(src)
    expect(spans.length).toBe(1)
    const [start, end] = spans[0] as [number, number]
    const boundary = src.slice(start, end)
    // The fallback is the same pills with none pressed; the children carry the state.
    expect(boundary).toMatch(/fallback=\{<TimeframeSelector timeframes=\{timeframes\} \/>\}/)
    expect(boundary).toMatch(/activeTimeframe=\{activeTimeframe\}/)

    // Outside that boundary, activeTimeframe is only the prop it destructures and
    // the TimeframeSelector component's own parameter.
    const selector = /function TimeframeSelector\([\s\S]*?\n\}\n/.exec(src)
    expect(selector).not.toBeNull()
    const outside = [...src.matchAll(/\bactiveTimeframe\b/g)]
      .map((m) => m.index)
      .filter((at) => !inside(spans, at))
      .filter(
        (at) => !(selector && at > selector.index && at < selector.index + selector[0].length)
      )
    expect(outside.length).toBe(1)
  })
})
