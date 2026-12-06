// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import type { ComponentType } from 'react'
import { prerender } from 'react-dom/static'
import { describe, expect, it, vi } from 'vitest'
import { stripComments } from '@/lib/__tests__/source-scan'
import { TabStateBoundary } from '../tab-state-boundary'

vi.mock('next/navigation', () => ({
  usePathname: () => '/projects',
  useRouter: () => ({ push() {}, replace() {}, prefetch() {}, back() {} }),
  useSearchParams: () => new URLSearchParams(),
}))

/**
 * Project pages prerender with `force-static`, where `?tab=` reads as empty, so
 * anything that depends on the active tab must be browser-rendered or it hydrates
 * against the wrong tab (React #418). TabStateBoundary is that browser-only
 * Suspense boundary; these tests pin its server and browser behaviour, that every
 * tab consumer renders tab-dependent output inside one, and that each page's
 * prerender holds its default tab (the canonical URL's content) whatever ?tab= says.
 */

const tree = (
  <main>
    <TabStateBoundary fallback={<p>fallback</p>} reason="test">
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
    // The fallback is the same pills with the default (first) one pressed, disabled
    // until the browser renders the live pills; the children carry the state.
    expect(boundary).toMatch(
      /fallback=\{\s*<TimeframeSelector\s+timeframes=\{timeframes\}\s+activeTimeframe=\{timeframes\[0\]\}\s+prerendered\s*\/>\s*\}/
    )
    expect(boundary).toMatch(/reason=\{TAB_STATE_REASON\}/)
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

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const path = join(dir, d.name)
    if (d.isDirectory()) return d.name === '__tests__' ? [] : tsxFiles(path)
    return d.name.endsWith('.tsx') ? [path] : []
  })
}

describe('TabStateBoundary callers', () => {
  it('every <TabStateBoundary> passes a reason', () => {
    let count = 0
    for (const file of tsxFiles(join(ROOT, 'src'))) {
      const src = stripComments(readFileSync(file, 'utf8'))
      for (const m of src.matchAll(/<TabStateBoundary\b/g)) {
        // The opening tag ends at the first `>` outside braces (fallback JSX nests `>`).
        let depth = 0
        let end = m.index
        for (; end < src.length; end++) {
          const c = src[end]
          if (c === '{') depth++
          else if (c === '}') depth--
          else if (c === '>' && depth === 0) break
        }
        count++
        expect(src.slice(m.index, end), `${file} lacks reason=`).toMatch(/\breason=/)
      }
    }
    expect(count).toBeGreaterThanOrEqual(7)
  })
})

/** The `const tabs = [...] as const` tuple, in order. */
function tabsOf(src: string): string[] {
  const tuple = /const tabs = \[([^\]]*)\] as const/.exec(src)?.[1]
  if (!tuple) throw new Error('no `const tabs = [...] as const` tuple')
  return [...tuple.matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1] as string)
}

const pascal = (tab: string) =>
  tab.replace(/(^|-)([a-z])/g, (_, _dash, c: string) => c.toUpperCase())
const label = (tab: string) => {
  const spaced = tab.replace(/-/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
/** Static `name="..."` props written in a tab file (ChartContainer titles, descriptions, captions). */
const props = (src: string, name: string) =>
  [...src.matchAll(new RegExp(`\\b${name}="([^"]+)"`, 'g'))].map((m) => m[1] as string)

describe('tab page prerender', () => {
  it.each(consumers.map((f) => [f.slice(ROOT.length + 1), f]))(
    '%s prerenders its default tab and pill, even for another ?tab=',
    async (_name, file) => {
      const src = stripComments(readFileSync(file, 'utf8'))
      const tabs = tabsOf(src)
      const [first, last] = [tabs[0] as string, tabs.at(-1) as string]
      const Default = `${pascal(first)}Tab`
      // The fallback is the default tab, the same component its children render for it.
      expect(src).toMatch(
        new RegExp(`<TabStateBoundary fallback=\\{<${Default} />\\} reason=\\{TAB_STATE_REASON\\}>`)
      )
      expect(src).toMatch(new RegExp(`activeTab === '${first}' && <${Default} />`))

      const dir = join(file, '..')
      const defaultSrc = stripComments(readFileSync(join(dir, `${Default}.tsx`), 'utf8'))
      const lastSrc = stripComments(readFileSync(join(dir, `${pascal(last)}Tab.tsx`), 'utf8'))
      const titles = props(defaultSrc, 'title')
      const texts = [...props(defaultSrc, 'description'), ...props(defaultSrc, 'caption')]
      const captions = [...defaultSrc.matchAll(/\bcaption=/g)].length
      expect(titles.length).toBeGreaterThan(0)
      expect(captions).toBeGreaterThan(0)

      const Page = ((await import(file)) as { default: ComponentType }).default
      const errors: unknown[] = []
      // The URL asks for the last tab; the prerender must not depend on it.
      const { prelude } = await prerender(
        <NuqsTestingAdapter searchParams={`?tab=${last}`}>
          <Page />
        </NuqsTestingAdapter>,
        { onError: (e) => void errors.push(e) }
      )
      const doc = new DOMParser().parseFromString(await new Response(prelude).text(), 'text/html')
      expect(errors).toEqual([])

      const headings = [...doc.querySelectorAll('h2, h3')].map((h) => h.textContent?.trim())
      for (const title of titles)
        expect(headings, `default tab heading "${title}"`).toContain(title)
      for (const title of props(lastSrc, 'title')) expect(headings).not.toContain(title)
      const body = doc.body.textContent ?? ''
      for (const text of texts) expect(body, `default tab text "${text}"`).toContain(text)
      expect(doc.querySelectorAll('[data-slot="chart-caption"]').length).toBeGreaterThanOrEqual(
        captions
      )

      const pills = [...doc.querySelectorAll('[data-testid="timeframe-selector"] button')]
      expect(pills.map((b) => b.textContent)).toEqual(tabs.map(label))
      expect(pills.every((b) => b.hasAttribute('disabled'))).toBe(true)
      const pressed = pills.filter((b) => b.getAttribute('aria-pressed') === 'true')
      expect(pressed.map((b) => b.textContent)).toEqual([label(first)])
    }
  )
})
