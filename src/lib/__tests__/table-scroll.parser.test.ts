// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createSeededRandom } from '@/lib/seeded-random'
import {
  focusablePre,
  rewriteLimit,
  TABLE_SCROLL_CLASS,
  TABLE_SCROLL_CLOSE,
  tableScrollOpen,
  wrapTables,
} from '../table-scroll'

/**
 * Differential test of table-scroll.ts against the real HTML parser (jsdom/parse5).
 *
 * Each rewrite (wrapTables, focusablePre, or both in sequence) must satisfy, for
 * every input it changes:
 * - (A) Prefix decomposition. With `limit = rewriteLimit(input, kind)`, the output
 *   is the rewrite of `input.slice(0, limit)` followed by `input.slice(limit)`
 *   unchanged, and that prefix has no bail point of its own.
 * - (B) Strict check on the prefix. Its output parses to the same tree as the
 *   prefix once the intended changes are undone: generated wrappers unwrapped and
 *   the `table-scroll` token removed from the input (wrap); tabindex="0" added, as
 *   the first attribute, to every PRE that has none (pre). Every wrapper must carry
 *   the generated attributes in label order and end with its TABLE, and every
 *   outermost table must sit directly in one; every output PRE must have a tabindex.
 * - (C) Whole-document check. The full output parses to the same tree as the full
 *   input after the same normalisation applied to both sides (lookalike wrappers
 *   unwrapped, the class token removed, tabindex="0" removed from PREs), which is
 *   what shows the unchanged remainder after the bail point still builds the same
 *   tree.
 *
 * Every parse runs twice: as the server document (no-quirks, inside the article
 * column, followed by the sidebar) and as an innerHTML fragment.
 */

const CASES = 3000
// ~2.5s alone; the pre-push hook runs the whole suite beside typecheck, so the
// 5s default is too tight for 3000 parser round-trips. Bounded, not unlimited.
const GENERATED_CASES_TIMEOUT_MS = 30_000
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

const CONTEXTS: [string, (html: string) => Element][] = [
  ['document', (html) => serverDocument(html).body],
  ['fragment', fragment],
]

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

const attrList = (e: Element | null) =>
  Array.from(e?.attributes ?? [], (a) => `${a.name}=${a.value}`).join(' ')

/** Problems with the generated wrappers in a prefix output; the wrappers are unwrapped afterwards. */
function checkAndUnwrap(root: ParentNode): string[] {
  const problems: string[] = []
  const wrappers = Array.from(root.querySelectorAll(`.${TABLE_SCROLL_CLASS}`))
  wrappers.forEach((w, i) => {
    const expected = fragment(`${tableScrollOpen(i + 1)}${TABLE_SCROLL_CLOSE}`).firstElementChild
    if (w.namespaceURI !== 'http://www.w3.org/1999/xhtml' || w.tagName !== 'DIV')
      problems.push(`wrapper ${i + 1} is a ${w.tagName}`)
    if (attrList(w) !== attrList(expected))
      problems.push(`wrapper ${i + 1} attributes ${attrList(w)}`)
    const tables = Array.from(w.children).filter((c) => c.tagName === 'TABLE')
    if (tables.length !== 1) problems.push(`wrapper ${i + 1} has ${tables.length} TABLE children`)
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

type Kind = 'wrap' | 'pre'
type Step = Kind | 'both'
type Rewrite = Record<Kind, (html: string) => string>

const SHIPPED: Rewrite = { wrap: wrapTables, pre: focusablePre }

/** (B): the strict check for a rewrite of a document with no bail point. */
function strictProblems(kind: Kind, before: string, after: string): string[] {
  if (after === before) return []
  const problems: string[] = []
  for (const [context, parse] of CONTEXTS) {
    const a = parse(before)
    const b = parse(after)
    if (kind === 'wrap') {
      stripStoredClasses(a)
      problems.push(...checkAndUnwrap(b).map((p) => `${context}: ${p}`))
    } else {
      addPreTabindex(a)
      if (
        b.querySelectorAll(`.${TABLE_SCROLL_CLASS}`).length !==
        a.querySelectorAll(`.${TABLE_SCROLL_CLASS}`).length
      )
        problems.push(`${context}: focusablePre changed a class`)
      for (const pre of b.querySelectorAll('pre'))
        if (!pre.hasAttribute('tabindex')) problems.push(`${context}: a PRE has no tabindex`)
    }
    if (a.innerHTML !== b.innerHTML) problems.push(`${context}: prefix tree differs`)
  }
  return problems
}

/** A div shaped like a wrapper, generated or stored (its class may have been stripped). */
function lookalike(el: Element): boolean {
  if (el.tagName !== 'DIV') return false
  const names = Array.from(el.attributes, (a) => a.name).sort()
  const shape = ['aria-label', 'role', 'tabindex']
  const allowed =
    names.join() === shape.join() ||
    names.join() === ['aria-label', 'class', 'role', 'tabindex'].join()
  return (
    allowed &&
    el.getAttribute('tabindex') === '0' &&
    el.getAttribute('role') === 'region' &&
    /^Table \d+$/.test(el.getAttribute('aria-label') ?? '') &&
    (!el.hasAttribute('class') || el.getAttribute('class') === TABLE_SCROLL_CLASS)
  )
}

/** (C): normalise both sides the same way, so the stored remainder after a bail point compares too. */
function normalise(kind: Kind, root: Element): string {
  if (kind === 'wrap') {
    for (const el of Array.from(root.querySelectorAll('div')).filter(lookalike))
      el.replaceWith(...Array.from(el.childNodes))
    stripStoredClasses(root)
  } else {
    for (const pre of root.querySelectorAll('pre'))
      if (pre.getAttribute('tabindex') === '0') pre.removeAttribute('tabindex')
  }
  return root.innerHTML
}

function wholeProblems(kind: Kind, before: string, after: string): string[] {
  if (after === before) return []
  return CONTEXTS.flatMap(([context, parse]) =>
    normalise(kind, parse(before)) === normalise(kind, parse(after))
      ? []
      : [`${context}: tree differs`]
  )
}

/** All three checks for one rewrite of `before`. */
function checkRewrite(kind: Kind, before: string, rewrite: Rewrite = SHIPPED): string[] {
  const after = rewrite[kind](before)
  if (after === before) return []
  const limit = rewriteLimit(before, kind)
  const prefix = before.slice(0, limit)
  const problems: string[] = []
  if (rewriteLimit(prefix, kind) !== prefix.length) problems.push(`${kind}: the prefix bails again`)
  if (after !== SHIPPED[kind](prefix) + before.slice(limit))
    problems.push(`${kind}: output is not rewrite(prefix) + remainder`)
  const prefixOut = after.endsWith(before.slice(limit))
    ? after.slice(0, after.length - (before.length - limit))
    : after
  problems.push(...strictProblems(kind, prefix, prefixOut).map((p) => `${kind} ${p}`))
  problems.push(...wholeProblems(kind, before, after).map((p) => `${kind} ${p}`))
  return problems
}

function run(step: Step, input: string): string {
  if (step === 'both') return focusablePre(wrapTables(input))
  return SHIPPED[step](input)
}

/** Problems for one input and step; [] when it holds. `both` checks each stage. */
function differential(step: Step, input: string): string[] {
  if (step !== 'both') return checkRewrite(step, input)
  return [...checkRewrite('wrap', input), ...checkRewrite('pre', wrapTables(input))]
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

function soup(rng: Rng, max: number): string {
  let out = ''
  const atoms = Math.floor(rng() * max) + 1
  for (let i = 0; i < atoms; i++) out += chance(rng, 0.3) ? tableAtom(rng) : flowAtom(rng)
  return out
}

/** Something that sets a bail point. */
function bailAtom(rng: Rng): string {
  return pick(rng, [
    () =>
      `${startTag(rng, pick(rng, BAIL))}${flowAtom(rng)}${chance(rng, 0.5) ? endTag(rng, 'svg') : ''}`,
    () => '<svg width="16" height="16"><path d="M0 0h16v16H0z"/></svg>',
    () => '<svg><style><table><tr><td>x</td></tr></table></style></svg>',
    () => '<math><mi><style>.x{}</style></mi></math>',
    () => '<template><table><tr><td>x</template>',
    () =>
      '<noscript><div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table></table></div>',
    () => '<select><option>a</option></select>',
    () => '<script><!--<script></script><table></table>--></script>',
    () => '<table><tr><td><table><tr><td>n</td></tr></table></td></tr></table>',
    () => '<table><tr><td>a</td></tr><table><tr><td>b</td></tr></table>',
    () => '<table><tr><td>unclosed',
    () => '</table>',
  ])()
}

/** Plain soup, or (about a third) tables first, then a bail point, then more soup. */
function generate(rng: Rng): { input: string; bailMode: boolean } {
  const bailMode = chance(rng, 0.35)
  let out = bailMode
    ? `${tableAtom(rng)}${soup(rng, 4)}${bailAtom(rng)}${soup(rng, 8)}`
    : soup(rng, 14)
  // Truncate inside a tag or a comment now and then.
  if (chance(rng, 0.05)) out = out.slice(0, Math.floor(rng() * out.length))
  return { input: out, bailMode }
}

// ---------------------------------------------------------------------------
// Fixed repros from the three review rounds
// ---------------------------------------------------------------------------

const ROW = '<tr><td>x</td></tr>'
const STORED = '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 9">'

/** Every malformed-markup repro from 25.1-REVIEW.md to -REVIEW-4.md; each also runs after a wrapped prefix. */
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
  'round 4 (WR-01)': [
    '<table><tr><td>wide</td></tr></table><p><svg width="16" height="16" aria-hidden="true"><path d="M0 0h16v16H0z"/></svg> Note</p><pre>long</pre>',
    `<table>${ROW}</table><pre>a</pre><table><tr><td><table>${ROW}</table></td></tr></table><pre>b</pre>`,
    `<table>${ROW}</table><p class="table-scroll">p</p><noscript>${STORED}<table>${ROW}</table></div>`,
    `<b><table>${ROW}</table><p>x<svg></b><table>${ROW}</table>`,
    `<a href="/x"><table><tr><td>${ROW}</td></tr></table>y</a><template></template></a>z`,
  ],
  'round 3 (WR-01, WR-02, IN-01, IN-03)': [
    '<div><svg></div><style><table></style><tr><td>x</td></tr></table><p>after</p>',
    '<span><svg></span><style><table></style><p>after</p></table><p>tail</p>',
    '<div><svg></div><textarea><table></textarea>x</table><p>after</p>',
    '<template><table><tr><td>x</template></table><p>after</p>',
    `<noscript>${STORED}<table>${ROW}</table></div>`,
    `<p><noscript>${STORED}<table>${ROW}</table></div><xmp>`,
    `<svg>${'<g>'.repeat(200)}${'</q>'.repeat(200)}`,
    `<svg><foreignObject>${'<div>'.repeat(200)}${'</q>'.repeat(200)}`,
    `<table><tr><td><svg><foreignObject>${'<div>'.repeat(200)}${'<td>'.repeat(200)}`,
    `<table><div>stray</div>${ROW}</table><p>after</p>`,
  ],
}

describe('table-scroll against the HTML parser', () => {
  for (const [round, repros] of Object.entries(REVIEW_REPROS)) {
    it(`review repros, ${round}: unchanged or the same tree`, () => {
      const prefixed = repros.flatMap((r) => [
        r,
        `<table>${ROW}</table><pre>p</pre><p class="table-scroll">s</p>${r}`,
      ])
      const failures = prefixed.flatMap((input) =>
        (['wrap', 'pre', 'both'] as const).flatMap((step) =>
          differential(step, input).map(
            (p) => `${step} ${JSON.stringify(input.slice(0, 120))}: ${p}`
          )
        )
      )
      expect(failures).toEqual([])
    })
  }

  it('positive controls: the checks reject outputs that misplace, mislabel or miss', () => {
    const input = `<table>${ROW}</table><p>after</p>`
    const good = wrapTables(input)
    const open = tableScrollOpen(1)
    const strict: Record<string, [Kind, string, string]> = {
      'close after the next paragraph': [
        'wrap',
        input,
        `${open}<table>${ROW}</table><p>after</p>${TABLE_SCROLL_CLOSE}`,
      ],
      'stray close': ['wrap', input, good.replace('</table></div>', '</table></div></div>')],
      'wrong label': ['wrap', input, good.replace('Table 1', 'Table 2')],
      'table left out': ['wrap', input, `${input}${open}${TABLE_SCROLL_CLOSE}`],
      'class kept': [
        'wrap',
        `<p class="table-scroll">x</p>${input}`,
        `<p class="table-scroll">x</p>${good}`,
      ],
      'pre missed': ['pre', '<pre>a</pre><pre>b</pre>', '<pre tabindex="0">a</pre><pre >b</pre>'],
    }
    for (const [name, [kind, before, after]] of Object.entries(strict)) {
      expect(strictProblems(kind, before, after), name).not.toEqual([])
    }
    expect(strictProblems('wrap', input, good)).toEqual([])
    // The whole-document check sees a broken tree beyond normalisation, also after a bail point.
    const tail = '<svg></svg><p>tail</p>'
    expect(
      wholeProblems(
        'wrap',
        input + tail,
        good.replace('</table></div>', '</table></div></div>') + tail
      )
    ).not.toEqual([])
    expect(wholeProblems('wrap', input + tail, `${good}<svg></svg></div><p>tail</p>`)).not.toEqual(
      []
    )
    expect(wholeProblems('wrap', input + tail, good + tail)).toEqual([])
    // The decomposition check rejects a rewrite past the bail point.
    const past = { ...SHIPPED, wrap: (h: string) => h.replaceAll('<pre>', '<pre tabindex="0">') }
    expect(checkRewrite('wrap', `<svg></svg><pre>x</pre>`, past)).not.toEqual([])
  })

  it(
    `${CASES} generated inputs: unchanged or the same tree`,
    () => {
      const rng = createSeededRandom(SEED)
      const failures: string[] = []
      let rewritten = 0
      let wrapped = 0
      let bailCases = 0
      let bailWrapped = 0
      for (let i = 0; i < CASES; i++) {
        const { input, bailMode } = generate(rng)
        const step = pick(rng, ['wrap', 'pre', 'both'] as const)
        const output = run(step, input)
        if (output !== input) rewritten += 1
        if (output.includes(tableScrollOpen(1))) wrapped += 1
        if (bailMode) {
          bailCases += 1
          if (output.includes(tableScrollOpen(1)) && rewriteLimit(input, 'wrap') < input.length)
            bailWrapped += 1
        }
        const problems = differential(step, input)
        if (problems.length > 0 && failures.length < 10)
          failures.push(`#${i} ${step} ${JSON.stringify(input)}: ${problems.join('; ')}`)
      }
      expect(failures).toEqual([])
      // Not vacuous: a large share of the corpus is actually rewritten and wrapped.
      expect(rewritten).toBeGreaterThan(CASES * 0.3)
      expect(wrapped).toBeGreaterThan(CASES * 0.15)
      // And the prefix-then-bail mode really wraps before a bail point.
      expect(bailCases).toBeGreaterThan(CASES * 0.25)
      expect(bailWrapped).toBeGreaterThan(bailCases * 0.4)
    },
    GENERATED_CASES_TIMEOUT_MS
  )
})
