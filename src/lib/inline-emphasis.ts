/**
 * Inline emphasis, CommonMark-style: the one parser behind both the plain-text
 * stripper (`stripMarkdownToPlain` in blog-excerpt.ts) and the title renderer
 * (`InlineMarkdown`), so a title is never styled by one rule and stripped by
 * another. Zero imports, so client code may load it.
 *
 * Backslash escapes and code spans are protected first, as CommonMark scans
 * them, so `\*literal\*` and `` `A*B` `` never read as emphasis. Then four rules
 * run in order, each removing its markers like `String#replace` would, while
 * every remaining character carries the emphasis its rule gave it. The text is
 * therefore exactly what sequential replacement produces, and the styles are
 * what a renderer draws.
 */

const ESCAPE_OPEN = ''
const ESCAPE_CLOSE = ''
const CODE_OPEN = ''
const CODE_CLOSE = ''
// Placeholder characters are removed from the input first, so every
// placeholder in the working text is one protectLiterals inserted.
const PLACEHOLDER_CHAR = /[-]/g
const PLACEHOLDER = /(\d+)|(\d+)/g
const ESCAPABLE = new Set('\\`*_{}[]()#+-.!')

/**
 * Replace backslash escapes and code spans with placeholders, scanning left to
 * right as CommonMark does: an escaped backtick opens nothing, and a backslash
 * inside a code span is literal. A code span is a run of N backticks closed by
 * the next run of exactly N; a run with no closer is literal text. Code span
 * contents are pushed to `codeSpans` and restored verbatim at the end.
 */
function protectLiterals(markdown: string, codeSpans: string[]): string {
  // Run lengths known to have no closer from some point on. Text only moves
  // forward, so a length with no closer stays closer-less, which keeps the
  // scan from re-searching the rest of the text for every unmatched run.
  const unclosed = new Set<number>()
  let out = ''
  let i = 0
  while (i < markdown.length) {
    const ch = markdown[i] as string
    const next = markdown[i + 1]
    if (ch === '\\' && next !== undefined && ESCAPABLE.has(next)) {
      out += `${ESCAPE_OPEN}${next.charCodeAt(0)}${ESCAPE_CLOSE}`
      i += 2
      continue
    }
    if (ch !== '`') {
      out += ch
      i++
      continue
    }
    let runEnd = i
    while (markdown[runEnd] === '`') runEnd++
    const length = runEnd - i
    const close = unclosed.has(length) ? -1 : closingRun(markdown, runEnd, length)
    if (close < 0) {
      unclosed.add(length)
      out += markdown.slice(i, runEnd)
      i = runEnd
      continue
    }
    out += `${CODE_OPEN}${codeSpans.push(markdown.slice(runEnd, close)) - 1}${CODE_CLOSE}`
    i = close + length
  }
  return out
}

/** Index of the next run of exactly `length` backticks at or after `from`, or -1. */
function closingRun(text: string, from: number, length: number): number {
  let start = text.indexOf('`', from)
  while (start >= 0) {
    let end = start
    while (text[end] === '`') end++
    if (end - start === length) return start
    start = text.indexOf('`', end)
  }
  return -1
}

// An opening marker must be followed by a non-space and a closing marker
// preceded by one, so `2 * 3 * 4` and `a ** b` stay literal. `_` and `__` also
// never open or close inside a word, so `Stage__c`, `Forecast_Category__c` and
// `lead_source` stay literal. Each body stops at the next marker that could
// open or close (an intraword `_`/`__` can do neither, so it may sit inside),
// which keeps every rule linear: an opener never rescans the text past a marker
// that failed to close it. Bodies may span a soft line break (`[\s\S]`), as
// single emphasis already can. The `d` flag only adds group indices.
const STRONG = 1
const EM = 2
const RULES: ReadonlyArray<{ pattern: RegExp; kept: readonly number[]; style: number }> = [
  { pattern: /\*\*(?=\S)((?:(?!\*\*)[\s\S])+?)(?<=\S)\*\*/dg, kept: [1], style: STRONG },
  {
    pattern:
      /(^|[^\p{L}\p{N}_])__(?=\S)((?:(?!__)[\s\S]|(?<=[\p{L}\p{N}])__(?=[\p{L}\p{N}]))+?)(?<=\S)__(?![\p{L}\p{N}_])/dgu,
    kept: [1, 2],
    style: STRONG,
  },
  { pattern: /(?<!\*)\*(?=[^\s*])([^*]*?[^\s*])\*(?!\*)/dg, kept: [1], style: EM },
  {
    pattern:
      /(^|[^\p{L}\p{N}_])_(?=[^\s_])((?:[^_]|(?<=[\p{L}\p{N}])_(?=[\p{L}\p{N}]))*?[^\s_])_(?![\p{L}\p{N}_])/dgu,
    kept: [1, 2],
    style: EM,
  },
]

interface Styled {
  text: string
  /** One style bitmask (STRONG | EM) per UTF-16 code unit of `text`. */
  styles: number[]
}

/** One rule, as `text.replace(pattern, kept groups)`, carrying each kept unit's style. */
function applyRule({ text, styles }: Styled, rule: (typeof RULES)[number]): Styled {
  let out = ''
  const outStyles: number[] = []
  const copy = (from: number, to: number, add: number) => {
    out += text.slice(from, to)
    for (let i = from; i < to; i++) outStyles.push((styles[i] as number) | add)
  }
  const body = rule.kept[rule.kept.length - 1]
  let last = 0
  for (const match of text.matchAll(rule.pattern)) {
    copy(last, match.index, 0)
    for (const group of rule.kept) {
      const span = match.indices?.[group]
      if (span) copy(span[0], span[1], group === body ? rule.style : 0)
    }
    last = match.index + match[0].length
  }
  copy(last, text.length, 0)
  return { text: out, styles: outStyles }
}

/** A run of text and the emphasis on it. `code` runs are code span contents, verbatim. */
interface InlineRun {
  text: string
  strong: boolean
  em: boolean
  code: boolean
}

/**
 * Split text into runs by the rules above. Text no rule matches is kept as
 * written, markers included (`Stage__c`, `2 * 3`, a stray `**`); an escape
 * becomes its character and a code span its contents. Adjacent runs that look
 * alike are merged and empty runs dropped. `prepare` may rewrite the protected
 * text before emphasis runs (the excerpt stripper drops images and links there).
 */
export function parseInlineEmphasis(
  value: string,
  prepare: (protectedText: string) => string = (text) => text
): InlineRun[] {
  const codeSpans: string[] = []
  const text = prepare(protectLiterals(value.replace(PLACEHOLDER_CHAR, ''), codeSpans))
  let styled: Styled = { text, styles: new Array<number>(text.length).fill(0) }
  for (const rule of RULES) styled = applyRule(styled, rule)

  const runs: InlineRun[] = []
  const push = (piece: string, style: number, code: boolean) => {
    if (piece === '') return
    const strong = (style & STRONG) !== 0
    const em = (style & EM) !== 0
    const last = runs[runs.length - 1]
    if (last && last.strong === strong && last.em === em && last.code === code) last.text += piece
    else runs.push({ text: piece, strong, em, code })
  }
  // Placeholders hold no marker character, so each lies inside one style span.
  const emitSpan = (piece: string, style: number) => {
    let last = 0
    for (const match of piece.matchAll(PLACEHOLDER)) {
      push(piece.slice(last, match.index), style, false)
      if (match[1] !== undefined) push(String.fromCharCode(Number(match[1])), style, false)
      else push(codeSpans[Number(match[2])] ?? '', style, true)
      last = match.index + match[0].length
    }
    push(piece.slice(last), style, false)
  }
  let start = 0
  for (let i = 1; i <= styled.text.length; i++) {
    if (i === styled.text.length || styled.styles[i] !== styled.styles[start]) {
      emitSpan(styled.text.slice(start, i), styled.styles[start] as number)
      start = i
    }
  }
  return runs
}

/** The text a reader sees once inline markdown is rendered: matched markers, escapes and code backticks removed. */
export function stripInlineEmphasis(value: string): string {
  return parseInlineEmphasis(value)
    .map((run) => run.text)
    .join('')
}
