// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createSeededRandom } from '@/lib/seeded-random'
import {
  focusablePre,
  TABLE_SCROLL_CLASS,
  TABLE_SCROLL_CLOSE,
  tableScrollOpen,
  wrapTables,
} from '../table-scroll'

/**
 * Differential test of table-scroll.ts against the real HTML parser (jsdom/parse5).
 *
 * For each input, the rewrite either returns it unchanged, or its output must parse
 * to the same tree as the input once the rewrite's intended changes are undone:
 * - wrapTables: every generated wrapper is unwrapped (children kept), and the
 *   `table-scroll` class token is removed from the input's elements. Every wrapper
 *   must carry the exact generated attributes in label order and a direct TABLE
 *   child, and every outermost table must sit directly in a wrapper.
 * - focusablePre: tabindex="0" is added, as the first attribute, to every input
 *   PRE that has no tabindex, and every output PRE must have one.
 *
 * Each input is parsed twice: as the server document (no-quirks, inside the
 * article column, followed by the sidebar) and as an innerHTML fragment.
 */

const CASES = 3000
const SEED = 'table-scroll-parser-v1'

function serverDocument(body: string): Document {
  return new DOMParser().parseFromString(
    `<!DOCTYPE html><html><head></head><body><main><article><div class="blog-content"><div id="part">${body}</div></div></article><aside id="sidebar">side</aside></main></body></html>`,
    'text/html'
  )
}

const fragmentHost = document.implementation.createHTMLDocument('')

function fragment(body: string): Element {
  const div = fragmentHost.createElement('div')
  div.innerHTML = body
  return div
}

const ASCII_SPACE = /[\t\n\f\r ]+/

/** Remove the table-scroll token from every element's class, dropping an emptied class. */
function stripStoredClasses(root: ParentNode): void {
  for (const el of root.querySelectorAll('[class]')) {
    const tokens = (el.getAttribute('class') ?? '').split(ASCII_SPACE).filter(Boolean)
    if (!tokens.includes(TABLE_SCROLL_CLASS)) continue
    const kept = tokens.filter((t) => t !== TABLE_SCROLL_CLASS)
    if (kept.length === 0) el.removeAttribute('class')
    else el.setAttribute('class', kept.join(' '))
  }
}

/** Give every HTML PRE without a tabindex a tabindex="0" as its first attribute. */
function addPreTabindex(root: ParentNode): void {
  for (const pre of root.querySelectorAll('pre')) {
    if (pre.hasAttribute('tabindex')) continue
    const attrs = Array.from(pre.attributes, (a) => [a.name, a.value] as const)
    for (const [name] of attrs) pre.removeAttribute(name)
    pre.setAttribute('tabindex', '0')
    for (const [name, value] of attrs) pre.setAttribute(name, value)
  }
}

/** Problems with the generated wrappers in `root`; the wrappers are unwrapped afterwards. */
function checkAndUnwrap(root: ParentNode, opens: number): string[] {
  const problems: string[] = []
  const wrappers = Array.from(root.querySelectorAll(`.${TABLE_SCROLL_CLASS}`))
  if (wrappers.length !== opens) problems.push(`${wrappers.length} wrappers for ${opens} opens`)
  wrappers.forEach((w, i) => {
    const expected = fragment(`${tableScrollOpen(i + 1)}${TABLE_SCROLL_CLOSE}`).firstElementChild
    const attrs = (e: Element | null) =>
      Array.from(e?.attributes ?? [], (a) => `${a.name}=${a.value}`)
    if (w.namespaceURI !== 'http://www.w3.org/1999/xhtml' || w.tagName !== 'DIV')
      problems.push(`wrapper ${i + 1} is a ${w.tagName}`)
    if (attrs(w).join(' ') !== attrs(expected).join(' '))
      problems.push(`wrapper ${i + 1} attributes ${attrs(w).join(' ')}`)
    if (!Array.from(w.children).some((c) => c.tagName === 'TABLE'))
      problems.push(`wrapper ${i + 1} has no TABLE child`)
    // Foster-parented content lands before the table; nothing may follow it, or the
    // wrapper closed late and took in content from after the table.
    if (w.lastChild?.nodeName !== 'TABLE')
      problems.push(`wrapper ${i + 1} does not end with its table`)
  })
  for (const table of root.querySelectorAll('table')) {
    if (table.parentElement?.closest('table')) continue
    if (!table.parentElement?.classList.contains(TABLE_SCROLL_CLASS))
      problems.push('an outermost table is not directly in a wrapper')
  }
  for (const w of wrappers) w.replaceWith(...Array.from(w.childNodes))
  return problems
}

type Step = 'wrap' | 'pre' | 'both'
type Rewrite = { wrap: (html: string) => string; pre: (html: string) => string }

const SHIPPED: Rewrite = { wrap: wrapTables, pre: focusablePre }

function run(step: Step, input: string, rewrite: Rewrite = SHIPPED): string {
  if (step === 'wrap') return rewrite.wrap(input)
  if (step === 'pre') return rewrite.pre(input)
  return rewrite.pre(rewrite.wrap(input))
}

const GENERATED_OPEN =
  /<div class="table-scroll" tabindex="0" role="region" aria-label="Table \d+">/g

/**
 * Problems for one input and step, in both parse contexts; [] when it holds. Each
 * function's intended change is undone only when that function changed its input:
 * a bail-out document keeps its stored classes and has no wrappers.
 */
function differential(step: Step, input: string, rewrite: Rewrite = SHIPPED): string[] {
  const wrapped = step === 'pre' ? input : rewrite.wrap(input)
  const output = step === 'wrap' ? wrapped : rewrite.pre(wrapped)
  if (output === input) return []
  const wrapChanged = wrapped !== input
  const preChanged = output !== wrapped
  const opens = output.match(GENERATED_OPEN)?.length ?? 0
  const problems: string[] = []
  const contexts: [string, () => ParentNode, () => ParentNode, (r: ParentNode) => string][] = [
    [
      'document',
      () => serverDocument(input).body,
      () => serverDocument(output).body,
      (r) => (r as HTMLElement).innerHTML,
    ],
    ['fragment', () => fragment(input), () => fragment(output), (r) => (r as Element).innerHTML],
  ]
  for (const [context, parseIn, parseOut, html] of contexts) {
    const before = parseIn()
    const after = parseOut()
    if (wrapChanged) {
      stripStoredClasses(before)
      problems.push(...checkAndUnwrap(after, opens).map((p) => `${context}: ${p}`))
    } else if (opens !== (input.match(GENERATED_OPEN)?.length ?? 0)) {
      problems.push(`${context}: a wrapper appeared outside wrapTables`)
    }
    if (preChanged) {
      addPreTabindex(before)
      for (const pre of after.querySelectorAll('pre')) {
        if (!pre.hasAttribute('tabindex')) problems.push(`${context}: a PRE has no tabindex`)
      }
    }
    if (html(before) !== html(after)) problems.push(`${context}: tree differs`)
  }
  return problems
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

type Rng = () => number

const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)] as T
const chance = (rng: Rng, p: number) => rng() < p

const CLASS_VALUES = [
  '"table-scroll"',
  "'table-scroll'",
  'table-scroll',
  '"x table-scroll"',
  '"table-scroll  y"',
  '"table&#45;scroll"',
  '"a&Tab;table-scroll"',
  '"table-scrolling"',
  '""',
]

/** One attribute with its leading separator (whitespace, or a `/` acting as one). */
function attribute(rng: Rng): string {
  const sep = pick(rng, [' ', ' ', '  ', '\n', ' / '])
  const attr = pick(rng, [
    () => `class=${pick(rng, CLASS_VALUES)}`,
    () => `CLASS=${pick(rng, CLASS_VALUES)}`,
    () => `tabindex=${pick(rng, ['"0"', '"-1"', '5', '""'])}`,
    () => 'tabindex',
    () =>
      `title="${pick(rng, ['<table>', '</table>', '<pre>', 'see <table> and </table>', '&quot;'])}"`,
    () => `title='${pick(rng, ['<table>', '</div>', '<pre class="x">'])}'`,
    () => `data-x=${pick(rng, ['<table', 'a"b', "a'b", '</table', '<pre'])}`,
    () => 'id="i"',
    () => 'hidden',
    () => `role="${pick(rng, ['region', 'button'])}"`,
  ])()
  return `${sep}${attr}`
}

function startTag(rng: Rng, name: string): string {
  const shown = chance(rng, 0.15) ? name.toUpperCase() : name
  let attrs = ''
  const count = chance(rng, 0.5) ? 0 : Math.floor(rng() * 3) + 1
  for (let i = 0; i < count; i++) {
    const a = attribute(rng)
    // Glue a quoted value straight onto the next attribute now and then.
    attrs += i > 0 && /["']$/.test(attrs) && chance(rng, 0.3) ? a.trimStart() : a
  }
  return `<${shown}${attrs}${chance(rng, 0.08) ? '/' : ''}>`
}

const endTag = (rng: Rng, name: string) => `</${chance(rng, 0.15) ? name.toUpperCase() : name}>`

const FLOW = ['div', 'p', 'span', 'b', 'a', 'code', 'ul', 'li', 'pre']
const TABLE_PARTS = ['tr', 'td', 'th', 'caption', 'tbody', 'thead']
const RAW = ['style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'script']
const BAIL = ['svg', 'math', 'template', 'noscript', 'select', 'plaintext', 'frameset']

const TEXT = ['x', ' ', 'hello world', '&lt;table&gt;', 'a < b', '<', '&amp;', '\n']
const COMMENTS = [
  '<!-- c -->',
  '<!-- <table> -->',
  '<!-- </table> --!>',
  '<!-->',
  '<!--->',
  '<!---->',
  '<!x <table>>',
  '<?php echo "<table>" ?>',
  '</ x>',
  '</>',
  '<!DOCTYPE html>',
  '<![CDATA[ <table> ]]>',
]
const LOOKALIKES = ['<table"x>', '<tablex>', '</tablex>', '<pre-x>', '<preview>']

function rawText(rng: Rng): string {
  const name = pick(rng, RAW)
  const body = pick(rng, [
    '<table>',
    '</table>',
    '<pre>',
    '<div class="table-scroll">',
    `</${name}x>`,
    `</${name}`,
    '<!-- x -->',
    'plain',
  ])
  const close = chance(rng, 0.9) ? endTag(rng, name) : ''
  return `${startTag(rng, name)}${body}${close}`
}

/** A random flow atom (no table start tags). */
function flowAtom(rng: Rng): string {
  const r = rng()
  if (r < 0.25) return pick(rng, TEXT)
  if (r < 0.45) return startTag(rng, pick(rng, FLOW))
  if (r < 0.6) return endTag(rng, pick(rng, [...FLOW, 'td', 'tr', 'table', 'body', 'html']))
  if (r < 0.7) return pick(rng, COMMENTS)
  if (r < 0.78) return rawText(rng)
  if (r < 0.85) return startTag(rng, pick(rng, TABLE_PARTS))
  if (r < 0.88) return pick(rng, LOOKALIKES)
  if (r < 0.9) return '<script><!--<script></script><table></table>--></script>'
  if (r < 0.92) return startTag(rng, pick(rng, BAIL))
  return `${startTag(rng, pick(rng, FLOW))}${pick(rng, TEXT)}${endTag(rng, pick(rng, FLOW))}`
}

/** A table: usually well formed, sometimes with stray or foster-parented content. */
function tableAtom(rng: Rng): string {
  let inner = ''
  const rows = Math.floor(rng() * 3)
  for (let r = 0; r < rows; r++) {
    inner += chance(rng, 0.2) ? flowAtom(rng) : ''
    inner += startTag(rng, pick(rng, ['tr', 'tr', 'tbody', 'caption']))
    const cells = Math.floor(rng() * 3)
    for (let c = 0; c < cells; c++) {
      inner += startTag(rng, pick(rng, ['td', 'th']))
      const n = Math.floor(rng() * 3)
      for (let k = 0; k < n; k++) inner += chance(rng, 0.05) ? tableAtom(rng) : flowAtom(rng)
      if (chance(rng, 0.7)) inner += endTag(rng, pick(rng, ['td', 'th']))
    }
    if (chance(rng, 0.6)) inner += endTag(rng, 'tr')
  }
  const close = chance(rng, 0.9) ? endTag(rng, 'table') : ''
  return `${startTag(rng, 'table')}${inner}${close}`
}

function generate(rng: Rng): string {
  let out = ''
  const atoms = Math.floor(rng() * 14) + 1
  for (let i = 0; i < atoms; i++) out += chance(rng, 0.3) ? tableAtom(rng) : flowAtom(rng)
  // Truncate inside a tag or a comment now and then.
  if (chance(rng, 0.05)) out = out.slice(0, Math.floor(rng() * out.length))
  return out
}

// ---------------------------------------------------------------------------
// Fixed repros from the three review rounds
// ---------------------------------------------------------------------------

const ROW = '<tr><td>x</td></tr>'
const STORED = '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 9">'

/** Every malformed-markup repro from 25.1-REVIEW.md, -REVIEW-2.md and -REVIEW-3.md. */
const REVIEW_REPROS: Record<string, string[]> = {
  'round 1 (CR-01, WR-07)': [
    '<table><tr><td><table><tr><td>in</td></tr></table></td></tr></table><p>after</p>',
    `<!-- <table> --><p>a</p><table>${ROW}</table>`,
    '<a title="see <table> and </table>">t</a><p>after</p>',
    '<a title="<pre>">t</a><p>after</p>',
    '<pre tabindex>x</pre>',
    `<div class="table-scroll" tabindex="0" role="region" aria-label="Table 2"><table>${ROW}</table></div><table>${ROW}</table>`,
  ],
  'round 2 (CR-01, WR-01)': [
    '<div class="table-scroll"id="x">in</div><p>after</p>',
    "<span class='table-scroll'title=t>s</span><p>after</p>",
    `<svg><style>${STORED}<p>fake</p></div></style></svg><table>${ROW}</table>`,
    '<svg><style><table><tr><td>wide</td></tr></table></style></svg>',
  ],
  'round 3 (WR-01, WR-02, IN-01, IN-03)': [
    '<div><svg></div><style><table></style><tr><td>x</td></tr></table><p>after</p>',
    '<span><svg></span><style><table></style><p>after</p></table><p>tail</p>',
    '<div><svg></div><textarea><table></textarea>x</table><p>after</p>',
    '<template><table><tr><td>x</template></table><p>after</p>',
    `<noscript>${STORED}<table>${ROW}</table></div>`,
    `<p><noscript>${STORED}<table>${ROW}</table></div><xmp>`,
    `<svg>${'<g>'.repeat(2000)}${'</q>'.repeat(2000)}`,
    `<svg><foreignObject>${'<div>'.repeat(2000)}${'</q>'.repeat(2000)}`,
    `<table><tr><td><svg><foreignObject>${'<div>'.repeat(2000)}${'<td>'.repeat(2000)}`,
    `<table><div>stray</div>${ROW}</table><p>after</p>`,
  ],
}

describe('table-scroll against the HTML parser', () => {
  for (const [round, repros] of Object.entries(REVIEW_REPROS)) {
    it(`review repros, ${round}: unchanged or the same tree`, () => {
      const failures = repros.flatMap((input) =>
        (['wrap', 'pre', 'both'] as const).flatMap((step) =>
          differential(step, input).map(
            (p) => `${step} ${JSON.stringify(input.slice(0, 120))}: ${p}`
          )
        )
      )
      expect(failures).toEqual([])
    })
  }

  it('positive controls: the check rejects rewrites that misplace or mislabel a wrapper', () => {
    const input = `<table>${ROW}</table><p>after</p>`
    const broken: Record<string, Rewrite> = {
      'close after the next paragraph': {
        wrap: (h) =>
          h
            .replace('<table>', tableScrollOpen(1))
            .replace('</p>', `</p>${TABLE_SCROLL_CLOSE}`)
            .replace(tableScrollOpen(1), `${tableScrollOpen(1)}<table>`),
        pre: focusablePre,
      },
      'stray close': {
        wrap: (h) => wrapTables(h).replace('</table></div>', '</table></div></div>'),
        pre: focusablePre,
      },
      'wrong label': {
        wrap: (h) => wrapTables(h).replace('Table 1', 'Table 2'),
        pre: focusablePre,
      },
      'table left out': {
        wrap: (h) => `${h}${tableScrollOpen(1)}${TABLE_SCROLL_CLOSE}`,
        pre: focusablePre,
      },
      'class kept': {
        wrap: (h) => wrapTables(h).replace('<p>', '<p class="table-scroll">'),
        pre: focusablePre,
      },
      'pre missed': { wrap: wrapTables, pre: (h) => h.replace('<pre>', '<pre >') },
    }
    for (const [name, rewrite] of Object.entries(broken)) {
      const body = name === 'pre missed' ? `<pre>a</pre><pre>b</pre>${input}` : input
      expect(differential('both', body, rewrite), name).not.toEqual([])
    }
    expect(differential('both', `<pre>a</pre>${input}`)).toEqual([])
  })

  it(`${CASES} generated inputs: unchanged or the same tree`, () => {
    const rng = createSeededRandom(SEED)
    const failures: string[] = []
    let rewritten = 0
    let wrapped = 0
    for (let i = 0; i < CASES; i++) {
      const input = generate(rng)
      const step = pick(rng, ['wrap', 'pre', 'both'] as const)
      const output = run(step, input)
      if (output !== input) rewritten += 1
      if (output.includes(tableScrollOpen(1))) wrapped += 1
      const problems = differential(step, input)
      if (problems.length > 0 && failures.length < 10)
        failures.push(`#${i} ${step} ${JSON.stringify(input)}: ${problems.join('; ')}`)
    }
    expect(failures).toEqual([])
    // Not vacuous: a large share of the corpus is actually rewritten and wrapped.
    expect(rewritten).toBeGreaterThan(CASES * 0.3)
    expect(wrapped).toBeGreaterThan(CASES * 0.15)
  })
})
