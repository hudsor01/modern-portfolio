// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openingTags, stripComments } from '../../../lib/__tests__/source-scan'

/**
 * A chart caption is ChartContainer's `caption` prop, never a paragraph inside the
 * chart component. The chart root fills a fixed-height CHART_BOX, so a `<p>` beside
 * its ResponsiveContainer is clipped by the box or pushed past the card, and making
 * room for it inside the box shrinks the plot. ChartContainer renders the caption
 * below the box as the card's last child, from first paint.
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

/** Every .tsx under src/app/projects/<slug>/_components, tests excluded. */
function componentFiles(): string[] {
  return readdirSync(PROJECTS)
    .map((slug) => join(PROJECTS, slug, '_components'))
    .filter((dir) => existsSync(dir))
    .flatMap(walk)
    .sort()
}

/** Index just past the `>` that ends the JSX tag starting at `from` (braces and quotes respected). */
function tagEnd(src: string, from: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = from; i < src.length; i++) {
    const ch = src[i] as string
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{') depth++
    else if (ch === '}') depth--
    else if (ch === '>' && depth === 0) return i + 1
  }
  return src.length
}

interface JsxNode {
  name: string
  children: JsxNode[]
}

/**
 * The JSX element tree of a source, by tag name. A `<` right after a word, `)` or `]`
 * is a type argument (`useState<number>`), not a tag; fragments are transparent.
 */
function jsxTree(source: string): JsxNode {
  const src = stripComments(source)
  const root: JsxNode = { name: '#root', children: [] }
  const stack: JsxNode[] = [root]
  const TAG = /<(\/?)([A-Za-z][\w.]*)(?=[\s/>])/g
  for (let m = TAG.exec(src); m; m = TAG.exec(src)) {
    if (m.index > 0 && /[\w$.)\]]/.test(src[m.index - 1] as string)) continue
    const [, slash, name] = m as unknown as [string, string, string]
    if (slash) {
      const at = stack.map((n) => n.name).lastIndexOf(name)
      if (at > 0) stack.length = at
      continue
    }
    const node: JsxNode = { name, children: [] }
    ;(stack[stack.length - 1] as JsxNode).children.push(node)
    const end = tagEnd(src, m.index)
    if (src[end - 2] !== '/') stack.push(node)
    TAG.lastIndex = end
  }
  return root
}

const ITALIC_CAPTION =
  /<p\b[^>]*\btext-center\b[^>]*\bitalic\b|<p\b[^>]*\bitalic\b[^>]*\btext-center\b/

/** Captions rendered inside a chart component, empty when there are none. */
function inChartCaptionProblems(src: string): string[] {
  const problems: string[] = []
  if (ITALIC_CAPTION.test(stripComments(src))) problems.push('text-center italic <p> caption')
  const visit = (node: JsxNode) => {
    const names = node.children.map((c) => c.name)
    if (names.includes('ResponsiveContainer') && names.includes('p')) {
      problems.push(`<p> beside a ResponsiveContainer in <${node.name}>`)
    }
    node.children.forEach(visit)
  }
  visit(jsxTree(src))
  return [...new Set(problems)]
}

/**
 * Problems with each ChartContainer `caption=` in a file: a caption is a non-empty
 * string literal, or `{name}` for a `const name` declared in the same file.
 * Returns the captions found and the problems.
 */
function captionProps(source: string): { captions: string[]; problems: string[] } {
  const src = stripComments(source)
  const captions: string[] = []
  const problems: string[] = []
  for (const tag of openingTags(src, 'ChartContainer')) {
    const m = /\bcaption=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag)
    if (!m) continue
    if (m[1] !== undefined) {
      if (m[1].trim() === '') problems.push('empty caption=""')
      else captions.push(m[1])
      continue
    }
    const expr = (m[2] as string).trim()
    if (!/^[A-Za-z_$][\w$]*$/.test(expr) || expr === 'undefined') {
      problems.push(`caption={${expr}} is not a named constant`)
    } else if (!new RegExp(`\\bconst\\s+${expr}\\s*=`).test(src)) {
      problems.push(`caption={${expr}} has no const ${expr} in the file`)
    } else captions.push(expr)
  }
  return { captions, problems }
}

describe('inChartCaptionProblems detector', () => {
  const chart = (body: string) => `const C = memo(function C() {
    const [n] = useState<number>(0)
    return (
      <div className="h-full w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}><Bar dataKey="v" /></BarChart>
        </ResponsiveContainer>
        ${body}
      </div>
    )
  })`
  it('accepts a plain fill root with only the ResponsiveContainer', () => {
    expect(inChartCaptionProblems(chart(''))).toEqual([])
  })
  it('flags a text-center italic caption, in either class order', () => {
    expect(inChartCaptionProblems(chart('<p className="mt-4 text-center italic">x</p>'))).toContain(
      'text-center italic <p> caption'
    )
    expect(inChartCaptionProblems('<p className={cn("italic", "text-center")}>x</p>')).toContain(
      'text-center italic <p> caption'
    )
  })
  it('flags any <p> beside the ResponsiveContainer', () => {
    expect(inChartCaptionProblems(chart('<p className="mt-2">Plain caption</p>'))).toEqual([
      '<p> beside a ResponsiveContainer in <div>',
    ])
  })
  it('flags a <p> beside the ResponsiveContainer whatever the root classes', () => {
    const flex = `return (
      <div className="flex h-full w-full flex-col">
        <ResponsiveContainer width="100%" height="100%"><LineChart /></ResponsiveContainer>
        <p>x</p>
      </div>
    )`
    expect(inChartCaptionProblems(flex)).toContain('<p> beside a ResponsiveContainer in <div>')
  })
  it('flags the 2414be5d flex-col + min-h-0 flex-1 caption', () => {
    const wrapped = `return (
      <div className="flex h-full w-full flex-col">
        <div className="min-h-0 flex-1">
          <ResponsiveContainer width="100%" height="100%"><LineChart /></ResponsiveContainer>
        </div>
        <p className="mt-4 text-center italic">x</p>
      </div>
    )`
    expect(inChartCaptionProblems(wrapped)).toEqual(['text-center italic <p> caption'])
  })
  it('ignores a <p> in a tooltip component that is not beside the ResponsiveContainer', () => {
    const tooltip = `function Tip() { return <div className="p-2"><p>label</p></div> }
    ${chart('')}`
    expect(inChartCaptionProblems(tooltip)).toEqual([])
  })
  it('ignores comments', () => {
    expect(
      inChartCaptionProblems(chart('{/* <p className="text-center italic">x</p> */}'))
    ).toEqual([])
  })
})

describe('captionProps detector', () => {
  it('collects a literal caption and a named const caption', () => {
    const src = `const cap = \`a \${b}\`
    <ChartContainer title="T" caption="Literal text" size="sm"><X /></ChartContainer>
    <ChartContainer title="U" caption={cap}><Y /></ChartContainer>
    <ChartContainer title="V"><Z /></ChartContainer>`
    expect(captionProps(src)).toEqual({ captions: ['Literal text', 'cap'], problems: [] })
  })
  it('flags an empty, undefined, inline or undeclared caption', () => {
    const src = `<ChartContainer caption=""><X /></ChartContainer>
    <ChartContainer caption={undefined}><X /></ChartContainer>
    <ChartContainer caption={a ? 'x' : 'y'}><X /></ChartContainer>
    <ChartContainer caption={missing}><X /></ChartContainer>`
    expect(captionProps(src).problems).toEqual([
      'empty caption=""',
      'caption={undefined} is not a named constant',
      "caption={a ? 'x' : 'y'} is not a named constant",
      'caption={missing} has no const missing in the file',
    ])
    expect(captionProps(src).captions).toEqual([])
  })
})

describe('project chart captions live on ChartContainer', () => {
  const files = componentFiles()
  const sources = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]))
  const charts = files.filter((f) => (sources.get(f) ?? '').includes('<ResponsiveContainer'))

  // Measured 24 files rendering a ResponsiveContainer; the floor catches a scan gone vacuous.
  it('scans the chart components', () => {
    expect(charts.length).toBeGreaterThanOrEqual(22)
  })
  for (const f of files) {
    it(`no caption inside a chart: ${relative(PROJECTS, f)}`, () => {
      expect(inChartCaptionProblems(sources.get(f) ?? '')).toEqual([])
    })
  }

  // 19 chart cards carry a caption: commission x4, CLV x3, multi-channel attribution x4,
  // partner-performance x2, revenue-operations-center x4, cac-unit-economics x2.
  it('every ChartContainer caption is a real value, and at least 19 are set', () => {
    const problems: string[] = []
    let found = 0
    for (const f of files) {
      const r = captionProps(sources.get(f) ?? '')
      found += r.captions.length
      for (const p of r.problems) problems.push(`${relative(PROJECTS, f)}: ${p}`)
    }
    expect(problems).toEqual([])
    expect(found).toBeGreaterThanOrEqual(19)
  })
})
