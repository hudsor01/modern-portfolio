import { readdirSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

/**
 * Shared source-scan primitives for the hex / colour-function guards.
 * Not collected by vitest (no `.test.` in the name).
 */

const SKIP_DIRS = new Set(['__tests__', 'node_modules'])

/**
 * Absolute paths of the files under directory `root` (repo-relative or absolute) whose name matches
 * `pattern`, depth first. A directory is not entered when `skip(name, fullPath)` is true.
 */
export function filesUnder(
  root: string,
  pattern: RegExp,
  skip: (name: string, full: string) => boolean = () => false
): string[] {
  const out: string[] = []
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) {
        if (!skip(name, full)) visit(full)
      } else if (pattern.test(name)) {
        out.push(full)
      }
    }
  }
  visit(isAbsolute(root) ? root : join(process.cwd(), root))
  return out
}

/** Absolute paths of .ts/.tsx files under a repo-relative file or directory. */
export function walk(root: string): string[] {
  const abs = join(process.cwd(), root)
  if (!statSync(abs).isDirectory()) return [abs]
  return filesUnder(root, /\.(ts|tsx)$/, (name) => SKIP_DIRS.has(name))
}

export function rel(file: string): string {
  return relative(process.cwd(), file)
}

/**
 * Every production .ts/.tsx file under the repo-relative `roots` (default `src`) as
 * `{ path, source }`, tests and `__tests__` excluded.
 */
export function scannedSources(
  roots: readonly string[] = ['src']
): Array<{ path: string; source: string }> {
  return roots
    .flatMap(walk)
    .map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))
    .filter((s) => !/(?:__tests__\/|\.test\.tsx?$)/.test(s.path))
}

/** True for the three characters that open a JS string or template literal. */
export function isQuote(ch: string): boolean {
  return ch === '"' || ch === "'" || ch === '`'
}

/** Index just past the `>` that ends the JSX tag whose text begins at `from` (braces and strings skipped), or `src.length`. */
export function jsxTagEnd(src: string, from: number): number {
  let depth = 0
  for (let i = from; i < src.length; i++) {
    const ch = src[i]!
    if (isQuote(ch)) i = stringEnd(src, i)
    else if (ch === '{') depth++
    else if (ch === '}') depth--
    else if (ch === '>' && depth === 0) return i + 1
  }
  return src.length
}

/**
 * Index of the closing quote of the string literal that opens at `at` (a backslash skips
 * the next character), or `src.length` when it never closes. A template literal's `${…}`
 * is not entered.
 */
export function stringEnd(src: string, at: number): number {
  const quote = src[at]
  for (let i = at + 1; i < src.length; i++) {
    if (src[i] === '\\') i++
    else if (src[i] === quote) return i
  }
  return src.length
}

/** Lexer frame: code, a template literal, a JSX tag, or JSX children text. */
type Frame =
  | { kind: 'js'; depth: number }
  | { kind: 'template'; start: number }
  | { kind: 'tag'; closing: boolean }
  | { kind: 'text' }

/** Previous code characters after which `<` opens JSX and `/` opens a regex literal. */
const EXPRESSION_START = new Set([...'([{,;:?=!&|+-*%~^>'])
/** Keywords after which an expression starts. */
const EXPRESSION_KEYWORDS = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'yield',
  'await',
  'default',
])

interface Lexed {
  /** The source with comments removed; strings, templates, regexes and JSX text kept. */
  code: string
  /** 1-based lines where a `'`/`"` string in code ran into a line break (lexer out of sync). */
  desyncs: number[]
  /** True when the lexer ended back in top-level code (every JSX element, template and brace closed). */
  balanced: boolean
  /**
   * Every string literal as written, quotes included: code strings, JSX attribute strings
   * and whole template literals (interpolations kept). JSX text is not a string.
   */
  strings: string[]
}

/**
 * Comment stripping with JSX awareness. Apostrophes and `//` in JSX text ("we're",
 * "https://…") are text, not string delimiters or comments; JSX attribute strings and
 * `{…}` expression containers, template literals (with `${…}`), and regex literals are
 * tracked so a quote inside any of them cannot desynchronise the rest of the file.
 * `<` opens JSX only where an expression can start (so `a < b` and `Array<T>` do not).
 */
export function lex(src: string): Lexed {
  let out = ''
  const desyncs: number[] = []
  const strings: string[] = []
  const stack: Frame[] = [{ kind: 'js', depth: 0 }]
  /** Last significant code character ('' at the start; 'a' after a value or a word). */
  let prev = ''
  let i = 0
  const lineAt = (at: number) => src.slice(0, at).split('\n').length
  const exprStart = () => prev === '' || EXPRESSION_START.has(prev)
  const skipComment = (): boolean => {
    if (src[i] !== '/') return false
    if (src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++
      return true
    }
    if (src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      i = end === -1 ? src.length : end + 2
      return true
    }
    return false
  }
  /** Copies a quoted string; in code, a line break ends it and is recorded as a desync. */
  const copyString = (quote: string, inCode: boolean) => {
    const start = out.length
    out += quote
    i++
    while (i < src.length) {
      const ch = src[i]!
      if (ch === '\\' && i + 1 < src.length) {
        out += ch + src[i + 1]
        i += 2
        continue
      }
      if (ch === '\n' && inCode) {
        desyncs.push(lineAt(i))
        strings.push(out.slice(start))
        return
      }
      out += ch
      i++
      if (ch === quote) break
    }
    strings.push(out.slice(start))
  }
  /** After a JSX element closes, the enclosing code sees a value. */
  const closeElement = () => {
    if (stack[stack.length - 1]?.kind === 'js') prev = 'a'
  }

  while (i < src.length) {
    const frame = stack[stack.length - 1]!
    const ch = src[i]!
    const next = src[i + 1]

    if (frame.kind === 'template') {
      if (ch === '\\' && next !== undefined) {
        out += ch + next
        i += 2
      } else if (ch === '`') {
        out += ch
        i++
        stack.pop()
        strings.push(out.slice(frame.start))
        prev = 'a'
      } else if (ch === '$' && next === '{') {
        out += '${'
        i += 2
        stack.push({ kind: 'js', depth: 0 })
        prev = '{'
      } else {
        out += ch
        i++
      }
      continue
    }

    if (frame.kind === 'text') {
      if (ch === '{') {
        out += ch
        i++
        stack.push({ kind: 'js', depth: 0 })
        prev = '{'
      } else if (ch === '<') {
        // `</` opens a closing tag; consume the slash so `</>` is not read as `/>`.
        const closing = next === '/'
        out += closing ? '</' : ch
        i += closing ? 2 : 1
        stack.push({ kind: 'tag', closing })
      } else {
        out += ch
        i++
      }
      continue
    }

    if (frame.kind === 'tag') {
      if (skipComment()) continue
      if (ch === '"' || ch === "'") {
        copyString(ch, false)
      } else if (ch === '{') {
        out += ch
        i++
        stack.push({ kind: 'js', depth: 0 })
        prev = '{'
      } else if (ch === '/' && next === '>') {
        out += '/>'
        i += 2
        stack.pop()
        closeElement()
      } else if (ch === '>') {
        out += ch
        i++
        stack.pop()
        if (frame.closing) {
          if (stack[stack.length - 1]?.kind === 'text') stack.pop()
          closeElement()
        } else {
          stack.push({ kind: 'text' })
        }
      } else {
        out += ch
        i++
      }
      continue
    }

    // Code.
    if (/\s/.test(ch)) {
      out += ch
      i++
    } else if (skipComment()) {
      // comment dropped
    } else if (ch === '"' || ch === "'") {
      copyString(ch, true)
      prev = 'a'
    } else if (ch === '`') {
      stack.push({ kind: 'template', start: out.length })
      out += ch
      i++
    } else if (ch === '/' && exprStart()) {
      // Regex literal: up to an unescaped `/` outside a class, then its flags.
      let j = i + 1
      let inClass = false
      for (; j < src.length && src[j] !== '\n'; j++) {
        if (src[j] === '\\') j++
        else if (src[j] === '[') inClass = true
        else if (src[j] === ']') inClass = false
        else if (src[j] === '/' && !inClass) break
      }
      if (src[j] === '/') {
        j++
        while (j < src.length && /[a-z]/i.test(src[j]!)) j++
        out += src.slice(i, j)
        i = j
        prev = 'a'
      } else {
        out += ch
        i++
        prev = ch
      }
    } else if (ch === '<' && exprStart() && next !== undefined && /[A-Za-z_$>]/.test(next)) {
      out += ch
      i++
      stack.push({ kind: 'tag', closing: false })
    } else if (ch === '{') {
      frame.depth++
      out += ch
      i++
      prev = ch
    } else if (ch === '}') {
      out += ch
      i++
      if (frame.depth === 0 && stack.length > 1) {
        stack.pop()
        if (stack[stack.length - 1]?.kind === 'template') prev = 'a'
      } else {
        frame.depth--
        prev = ch
      }
    } else if (/[\w$]/.test(ch)) {
      const word = /^[\w$]+/.exec(src.slice(i))![0]
      out += word
      i += word.length
      prev = EXPRESSION_KEYWORDS.has(word) ? '(' : 'a'
    } else {
      out += ch
      i++
      prev = ch
    }
  }
  const root = stack[0] as { kind: 'js'; depth: number }
  return { code: out, desyncs, balanced: stack.length === 1 && root.depth === 0, strings }
}

/** Removes `//` and block comments; string, template, regex and JSX text contents are kept. */
export function stripComments(src: string): string {
  return lex(src).code
}

/**
 * A 3/4/6/8-digit hex colour anywhere in the source: a whole string, inside one
 * (`'1px solid #ccc'`, `'#abcdef 50%'`), or in a template. Not after a word character,
 * `&`, `.` or `#` (entities, private fields), and not a `url(#id)` reference.
 */
export const HEX_LITERAL =
  /(?<![\w&.#]|url\(\s*['"]?)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g

/** Hex+alpha concatenation: `${c}33` (closing quote or not) and `c + '33'`. */
export const HEX_ALPHA =
  /\$\{(?:[^{}]|\{[^{}]*\})*\}[0-9a-fA-F]{2}\b|\+\s*['"`][0-9a-fA-F]{2}['"`]/g

/** Style/SVG keys whose value is painted as a colour. */
const PAINT_KEY =
  '(?:fill|stroke|stopColor|floodColor|lightingColor|color|background|backgroundColor|backgroundImage|border(?:Top|Right|Bottom|Left|Block|Inline)?(?:Start|End)?Color|outlineColor|caretColor|textDecorationColor)'
const STRING = '"[^"]*"|\'[^\']*\'|`[^`]*`'

/**
 * A string literal on a paint key: a JSX attribute (`fill="red"`, ``fill={`white`}``) or
 * an object key (`borderColor: 'white'`). Group 1 is the quoted value. A CSS attribute
 * selector (`[stroke='#ccc']`) is not an assignment; its hex is still HEX_LITERAL's.
 */
const PAINT_STRING = new RegExp(`(?<![\\w[-])${PAINT_KEY}(?:=\\{?\\s*|\\s*:\\s*)(${STRING})`, 'g')

/** A template interpolation of a palette member: `${chartCssVars.chart1}`, `${chartTints['a']}`. */
const PALETTE_INTERPOLATION =
  /\$\{\s*(?:chartCssVars|chartTints|seriesColors|segmentColors)(?:\.[\w$]+|\[\s*(?:'[^']*'|"[^"]*")\s*\])\s*\}/g

/** The CSS a string literal (quotes included) holds, palette interpolations read as tokens. */
function cssOf(quoted: string): string {
  return quoted.slice(1, -1).replace(PALETTE_INTERPOLATION, 'var(--color-palette)')
}

/** CSS with whitespace collapsed and a single space after each comma, none inside brackets. */
function normaliseCss(css: string): string {
  return css
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
}

/** Every color-mix() interpolation space CSS Color 5 defines; polar ones take a hue method. */
const MIX_SPACE =
  '(?:srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|lab|oklab|xyz|xyz-d50|xyz-d65|(?:hsl|hwb|lch|oklch)(?: (?:shorter|longer|increasing|decreasing) hue)?)'
const TOKEN = String.raw`var\(--color-[a-z0-9-]+\)`
/** A color-mix() operand: a token, optionally weighted before or after it. */
const MIX_OPERAND = String.raw`(?:\d+(?:\.\d+)?% )?${TOKEN}(?: \d+(?:\.\d+)?%)?`
const TOKEN_COLOUR = new RegExp(
  String.raw`^(?:${TOKEN}|color-mix\(in ${MIX_SPACE}, ${MIX_OPERAND}, ${MIX_OPERAND}\)|url\(['"]?#[\w-]+['"]?\)|none|currentColor|inherit)$`,
  'i'
)

/**
 * The one rule for a colour written as a string in chart code, shared by the paint-key
 * rule and the colour-string rule: true when `css` (unquoted) is a `var(--color-…)`
 * token, a color-mix() of two such tokens (each optionally weighted) in any CSS
 * interpolation space, a `url(#…)` reference, `none`, `currentColor` or `inherit`.
 * Whitespace is free (`srgb,var(…)`), and so is the letter case of function names and
 * keywords (`Color-Mix(in SRGB, …)`), as in CSS; custom property names are
 * case-sensitive, so every `var()` must name a lowercase `--color-…` token. A gradient,
 * `transparent`, a named colour or any other literal is not a token colour.
 */
function tokenColour(css: string): boolean {
  const v = normaliseCss(css)
  return (
    TOKEN_COLOUR.test(v) &&
    [...v.matchAll(/var\(([^)]*)\)/gi)].every((m) => /^--color-[a-z0-9-]+$/.test(m[1]!))
  )
}

/** CSS named colours (and `transparent`), for shorthand values such as `border: '1px solid red'`. */
const NAMED_COLOURS =
  'aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|transparent|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen'

/** A named colour, in any letter case as CSS reads it, inside a border/outline/shadow shorthand string. */
const SHORTHAND_NAMED_COLOUR = new RegExp(
  `(?<![\\w-])(?:border(?:Top|Right|Bottom|Left|Block|Inline)?|outline|boxShadow|textShadow)\\s*:\\s*(?:"[^"]*|'[^']*|\`[^\`]*)(?<![\\w-])(?:${NAMED_COLOURS})(?![\\w-])`,
  'gi'
)

/** The chart rule for a quoted paint value: its CSS is a `tokenColour`. */
const chartPaint = (quoted: string) => tokenColour(cssOf(quoted))

/**
 * `rule: match` for every literal paint in `src` (comments stripped by the caller or here):
 * a quoted value on a paint key that `allowed` rejects (by default the chart rule, the one
 * the colour-string rule also applies), and a named colour in a shorthand. A medium that
 * cannot resolve CSS variables (OG images, email) passes its own rule.
 */
export function paintLiterals(
  src: string,
  allowed: (quoted: string) => boolean = chartPaint
): string[] {
  const clean = stripComments(src)
  const out: string[] = []
  for (const m of clean.matchAll(PAINT_STRING)) {
    if (!allowed(m[1]!)) out.push(`paint-literal: ${m[0]}`)
  }
  for (const m of clean.matchAll(SHORTHAND_NAMED_COLOUR)) out.push(`named-colour: ${m[0]}`)
  return [...new Set(out)]
}

/** Index of the bracket that closes the one at `start` (strings skipped), or -1 when it never closes. */
export function bracketEnd(src: string, start: number): number {
  const open = src[start]!
  const close = open === '{' ? '}' : open === '[' ? ']' : ')'
  let depth = 0
  for (let i = start; i < src.length; i++) {
    const ch = src[i]!
    if (isQuote(ch)) i = stringEnd(src, i)
    else if (ch === open) depth++
    else if (ch === close && --depth === 0) return i
  }
  return -1
}

/** Index of the bracket that closes the one at `start`, skipping quoted strings. */
export function closing(src: string, start: number): number {
  const end = bracketEnd(src, start)
  return end === -1 ? src.length - 1 : end
}

/**
 * Every `<keywords> NAME [: type] =` declaration in `src` (`keywords` is a regex source,
 * e.g. `const` or `const|let`): the name and the index where its initializer starts.
 */
export function* declarationInitializers(
  src: string,
  keywords: string
): Generator<{ name: string; start: number }> {
  const decl = new RegExp(`\\b(?:${keywords})\\s+([\\w$]+)\\s*(?::[^=]+)?=(?!=)\\s*`, 'g')
  for (let m = decl.exec(src); m; m = decl.exec(src)) {
    yield { name: m[1]!, start: m.index + m[0].length }
  }
}

/**
 * Reads a top-level `cond ? a : b` of `expr` as a scanner walks it: call the returned
 * function with the index of each `?` or `:` found outside brackets, strings and JSX. It
 * returns `[then, else]` (the else side may itself be a ternary) once the matching `:` is
 * reached, else null. `?.` and `??` are not the operator.
 */
export function ternaryTracker(expr: string): (i: number) => [string, string] | null {
  let question = -1
  let nested = 0
  return (i) => {
    if (expr[i] === '?') {
      if (expr[i + 1] === '.' || expr[i + 1] === '?' || expr[i - 1] === '?') return null
      if (question === -1) question = i
      else nested++
    } else if (expr[i] === ':' && question !== -1) {
      if (nested > 0) nested--
      else return [expr.slice(question + 1, i).trim(), expr.slice(i + 1).trim()]
    }
    return null
  }
}

/** Top-level comma-separated parts of a literal body (brackets and strings respected). */
export function parts(body: string): string[] {
  const out: string[] = []
  let depth = 0
  let last = 0
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!
    if (isQuote(ch)) i = stringEnd(body, i)
    else if ('{[('.includes(ch)) depth++
    else if ('}])'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) {
      out.push(body.slice(last, i).trim())
      last = i + 1
    }
  }
  out.push(body.slice(last).trim())
  return out.filter(Boolean)
}

/** `key: value` pairs of an object literal `{ … }` (quoted keys unquoted). */
export function properties(literal: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const part of parts(literal.slice(1, -1))) {
    const m = /^(?:'([^']*)'|"([^"]*)"|([\w$]+))\s*:\s*([\s\S]+)$/.exec(part)
    if (m) out.set((m[1] ?? m[2] ?? m[3])!, m[4]!.trim())
  }
  return out
}

// ---------------------------------------------------------------------------
// Colour strings off the paint keys (G1 WR-02)
// ---------------------------------------------------------------------------

const NAMED_COLOUR_SET = new Set(NAMED_COLOURS.split('|'))
const PAINT_KEY_NAME = new RegExp(`^${PAINT_KEY}$`)
/** A colour function that builds a colour from others: a color-mix() or a CSS gradient. */
const COLOUR_FUNCTION =
  /(?<![\w-])(?:color-mix|(?:repeating-)?(?:linear|radial|conic)-gradient)\(/gi
/**
 * Text a colour value may follow inside a string: nothing, `[` (a Tailwind arbitrary
 * value), `_`, `(` or `,`, or CSS value words (`1px solid `, `0 0 4px `). After any other
 * word the function name is prose (`'a linear-gradient(ish) climb'`).
 */
const CSS_PREFIX =
  /(?:^|[[_(,])\s*$|^(?:\s*(?:-?\d*\.?\d+[a-z%]*|solid|dashed|dotted|double|groove|ridge|inset|outset|none|hidden|thin|medium|thick|var\([^)]*\)|url\([^)]*\)))+\s+$/i

/**
 * Each colour-building call in a string literal's CSS that is not a token colour: read
 * only where CSS is (CSS_PREFIX), with a Tailwind arbitrary value's `_` read as a space.
 */
function nonTokenColourCalls(quoted: string): string[] {
  const css = cssOf(quoted)
  const out: string[] = []
  for (const m of css.matchAll(COLOUR_FUNCTION)) {
    const prefix = css.slice(0, m.index)
    if (!CSS_PREFIX.test(prefix)) continue
    const open = m.index + m[0].length - 1
    let call = css.slice(m.index, closing(css, open) + 1)
    if (/\[\s*$/.test(prefix) || prefix.endsWith('_')) call = call.replace(/_/g, ' ')
    if (!tokenColour(call)) out.push(call)
  }
  return out
}

/** A non-named paint value: a palette reference, or a token / hex / colour-function string. */
const PAINT_VALUE =
  /^(?:(?:chartCssVars|chartTints|segmentColors|seriesColors)(?:\.[\w$]+|\[\s*(?:'[^']*'|"[^"]*")\s*\])|(['"`])(?:var\(--color-|color-mix\(|#[0-9a-fA-F]{3,8}\1|(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\()[\s\S]*)$/

/** True when `value` (unquoted) is exactly a CSS named colour, in any letter case. */
function namedColour(value: string): boolean {
  return NAMED_COLOUR_SET.has(value.trim().toLowerCase())
}

/** The unquoted text of a string literal with no interpolation, else null. */
function stringValue(expr: string): string | null {
  const m = /^(['"`])([\s\S]*)\1$/.exec(expr.trim())
  if (!m || (m[1] === '`' && m[2]!.includes('${'))) return null
  return m[2]!
}

/**
 * `const NAME = …` initializers that are literals: a string, or a `{ … }` / `[ … ]`
 * (`as const` / `satisfies` allowed after it). Name -> literal as written.
 */
function literalConsts(src: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const { name, start } of declarationInitializers(src, 'const|let')) {
    const ch = src[start]
    if (ch === '{' || ch === '[') {
      out.set(name, src.slice(start, closing(src, start) + 1))
    } else if (ch === "'" || ch === '"' || ch === '`') {
      const lit = /^(['"`])(?:[^\\]|\\.)*?\1/.exec(src.slice(start))?.[0]
      if (lit) out.set(name, lit)
    }
  }
  return out
}

/**
 * The string literals in an expression (template interpolations searched too) and the
 * expression with every string and template text removed (interpolated code kept).
 */
function expressionParts(expr: string): { strings: string[]; code: string } {
  const strings: string[] = []
  let code = ''
  let i = 0
  const readTemplate = () => {
    i++
    let text = ''
    let interpolated = false
    while (i < expr.length && expr[i] !== '`') {
      if (expr[i] === '\\') {
        text += expr.slice(i, i + 2)
        i += 2
      } else if (expr[i] === '$' && expr[i + 1] === '{') {
        const end = closing(expr, i + 1)
        const inner = expressionParts(expr.slice(i + 2, end))
        strings.push(...inner.strings)
        code += ` ${inner.code} `
        interpolated = true
        i = end + 1
      } else {
        text += expr[i]
        i++
      }
    }
    i++
    if (!interpolated) strings.push(text)
  }
  while (i < expr.length) {
    const ch = expr[i]!
    if (ch === "'" || ch === '"') {
      const lit = /^(['"])(?:[^\\]|\\.)*?\1/.exec(expr.slice(i))?.[0] ?? expr.slice(i)
      strings.push(lit.slice(1, -1))
      code += ' '
      i += lit.length
    } else if (ch === '`') {
      readTemplate()
      code += ' '
    } else {
      code += ch
      i++
    }
  }
  return { strings, code }
}

/**
 * The string values an expression's same-file const references can reach: `NAME`,
 * `NAME.key`, `NAME['key']`, `NAME[0]`, or `NAME[expr]` (every value of the literal).
 */
function reachableStrings(code: string, consts: Map<string, string>, depth = 0): string[] {
  if (depth > 4) return []
  const out: string[] = []
  const ref = /(?<![\w$.])([A-Za-z_$][\w$]*)((?:\s*(?:\??\.[\w$]+|\[[^\]]*\]))*)/g
  for (const m of code.matchAll(ref)) {
    const init = consts.get(m[1]!)
    if (init === undefined) continue
    const accessors = [...m[2]!.matchAll(/\.([\w$]+)|\[\s*([^\]]*?)\s*\]/g)]
    let values = [init]
    for (const [, dot, index] of accessors) {
      const key = dot ?? stringValue(index!) ?? (/^\d+$/.test(index!) ? index! : null)
      values = values.flatMap((v) => {
        if (v.startsWith('{')) {
          const props = properties(v)
          if (key === null) return [...props.values()]
          const hit = props.get(key)
          return hit === undefined ? [] : [hit]
        }
        if (v.startsWith('[')) {
          const items = parts(v.slice(1, -1))
          if (key !== null && /^\d+$/.test(key)) return items[Number(key)] ?? []
          return items
        }
        return []
      })
    }
    for (const v of values) {
      const str = stringValue(v)
      if (str !== null) out.push(str)
      else if (/^[A-Za-z_$][\w$.[\]'"]*$/.test(v.trim())) {
        out.push(...reachableStrings(v.trim(), consts, depth + 1))
      }
    }
  }
  return out
}

/** Paint-position expressions: `PAINT_KEY={expr}` attributes and `PAINT_KEY: expr` keys. */
function paintExpressions(src: string): { where: string; expr: string; at: number }[] {
  const out: { where: string; expr: string; at: number }[] = []
  const names = new Set(
    [...src.matchAll(/<([A-Za-z][\w$]*(?:\.[\w$]+)*)(?=[\s/>])/g)].map((m) => m[1]!)
  )
  for (const name of names) {
    let from = 0
    for (const tag of openingTags(src, name.replace(/[.$]/g, '\\$&'))) {
      const at = src.indexOf(tag, from)
      from = at + tag.length
      for (const [attr, value] of jsxAttributes(tag)) {
        if (PAINT_KEY_NAME.test(attr) && value.startsWith('{')) {
          out.push({ where: `${attr}=${value}`, expr: value.slice(1, -1), at })
        }
      }
    }
  }
  const key = new RegExp(`(?<![\\w$.\\-[])${PAINT_KEY}\\s*:\\s*(?![\\s'"\`])`, 'g')
  for (const m of src.matchAll(key)) {
    const start = m.index + m[0].length
    let depth = 0
    let end = start
    for (; end < src.length; end++) {
      const ch = src[end]!
      if (ch === "'" || ch === '"' || ch === '`') {
        const lit = /^(['"`])(?:[^\\]|\\.)*?\1/.exec(src.slice(end))?.[0]
        end += (lit?.length ?? 1) - 1
      } else if ('{[('.includes(ch)) depth++
      else if ('}])'.includes(ch)) {
        if (depth === 0) break
        depth--
      } else if ((ch === ',' || ch === ';' || ch === '\n') && depth === 0) break
    }
    const expr = src.slice(start, end).trim()
    if (expr) out.push({ where: `${m[0].replace(/\s+/g, '')}${expr}`, expr, at: m.index })
  }
  return out
}

/**
 * Callback parameters bound to the items of a same-file const list or map, with the
 * range of source the callback spans: `C.map((c) => …)` and `Object.values(C).map(…)`
 * bind `c` to `C[each]`, `Object.entries(C).map(([k, c]) => …)` binds `c`, and a
 * destructured `({ color, fill: f }) => …` binds `color` / `f` to that key of each item.
 */
function itemBindings(
  src: string,
  consts: ReadonlyMap<string, string>
): { range: [number, number]; names: Map<string, string> }[] {
  const out: { range: [number, number]; names: Map<string, string> }[] = []
  const call =
    /(?:\bObject\.(values|entries)\(\s*([A-Za-z_$][\w$]*)\s*\)|(?<![\w$.])([A-Za-z_$][\w$]*))\s*\.\s*(?:map|flatMap|forEach|filter|find|some|every)\s*\(\s*/g
  for (const m of src.matchAll(call)) {
    const list = (m[2] ?? m[3])!
    if (!consts.has(list)) continue
    const open = m.index + m[0].lastIndexOf('(')
    const end = closing(src, open)
    const head = src.slice(m.index + m[0].length).replace(/^function\s*[\w$]*\s*/, '')
    const params = head.startsWith('(')
      ? head.slice(1, closing(head, 0)).trim()
      : (/^[A-Za-z_$][\w$]*/.exec(head)?.[0] ?? '')
    const each = `${list}[each]`
    const names = new Map<string, string>()
    const first = params.startsWith('[')
      ? parts(params.slice(1, closing(params, 0)))[m[1] === 'entries' ? 1 : 0]
      : parts(params)[0]
    if (!first) continue
    if (first.startsWith('{')) {
      for (const p of parts(first.slice(1, closing(first, 0)))) {
        const [key, alias] = p.split(':').map((x) => x.trim().replace(/\s*=.*$/, ''))
        if (key && /^[A-Za-z_$][\w$]*$/.test(alias ?? key))
          names.set((alias ?? key)!, `${each}.${key}`)
      }
    } else {
      const name = first.replace(/\s*[:=].*$/, '')
      if (/^[A-Za-z_$][\w$]*$/.test(name)) names.set(name, each)
    }
    out.push({ range: [open, end], names })
  }
  return out
}

/**
 * Same-file helper bodies by name: `function NAME(…) { … }` and `const NAME = (…) => …`
 * (a block body, or an expression up to the end of its statement).
 */
function helperBodies(src: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of src.matchAll(/\bfunction\s+([\w$]+)\s*\(/g)) {
    const params = m.index + m[0].length - 1
    const body = src.indexOf('{', closing(src, params))
    if (body !== -1) out.set(m[1]!, src.slice(body, closing(src, body) + 1))
  }
  const arrow =
    /\b(?:const|let)\s+([\w$]+)\s*(?::[^=\n]+)?=\s*(?:async\s+)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=>\s*/g
  for (const m of src.matchAll(arrow)) {
    const start = m.index + m[0].length
    if (src[start] === '{' || src[start] === '(') {
      out.set(m[1]!, src.slice(start, closing(src, start) + 1))
      continue
    }
    const end = /[;\n]/.exec(src.slice(start))
    out.set(m[1]!, src.slice(start, end ? start + end.index : undefined))
  }
  return out
}

/**
 * True for a const whose name says it holds colours (`COLORS`, `barColours`, `PALETTE`,
 * `SLICE_PAINTS`, `fills`, `TINTS`, `shade`, `swatches`, `hues`).
 */
function colourContainerName(name: string): boolean {
  return /(?:^|[a-z0-9_$])(?:colou?r|palette|paint|fill|stroke|tint|shade|swatch|hue)(?:e?s)?$/i.test(
    name
  )
}

/** Every `{ … }` / `[ … ]` literal of a const initializer, nested literals included. */
function nestedLiterals(literal: string): string[] {
  const out = [literal]
  const values = literal.startsWith('{')
    ? [...properties(literal).values()]
    : parts(literal.slice(1, -1))
  for (const v of values) {
    if (v.startsWith('{') || v.startsWith('[')) out.push(...nestedLiterals(v))
  }
  return out
}

/**
 * `rule: match` for colour strings the paint-key rules cannot see (WR-02):
 * - `colour-string`: any string literal anywhere whose CSS builds a colour (a color-mix()
 *   or a gradient, not in prose) that is not a `tokenColour`, the same rule the paint
 *   keys are held to;
 * - `named-colour`, only where the string is used as a colour, so prose and labels are
 *   never read. Letter case never matters (CSS colour keywords are case-insensitive). A
 *   named colour is flagged in a paint-position expression (`fill={on ? 'red' : …}`);
 *   reached from one through a same-file `const`/`let` (`stroke={C.a}`), a callback over
 *   one (`C.map((c) => <Cell fill={c} />)`), or a same-file helper it calls
 *   (`stroke={pick(1)}`); or as a value of a colour map/list (a `{ … }` with no paint key,
 *   or a `[ … ]`, whose every value is a colour) that also holds a palette/token paint or
 *   whose name says it holds colours (`COLORS`, `PALETTE`, `barFills`). A list of colour
 *   words that is none of these (`['gold', 'silver']`, `{ won: 'green', lost: 'red' }`
 *   used as a variant) is a list of labels.
 */
export function colourStrings(raw: string): string[] {
  const { code, strings } = lex(raw)
  const out: string[] = []
  for (const s of strings) {
    if (nonTokenColourCalls(s).length > 0) out.push(`colour-string: ${s}`)
  }
  const consts = literalConsts(code)
  const bindings = itemBindings(code, consts)
  const helpers = helperBodies(code)
  /** The named colours an expression can paint: inline, through consts, items and helpers. */
  const reached = (expr: string, at: number, seen: Set<string>): string[] => {
    const { strings: inline, code: refs } = expressionParts(expr)
    let resolved = refs
    for (const { range, names } of bindings) {
      if (at <= range[0] || at >= range[1]) continue
      for (const [name, item] of names) {
        resolved = resolved.replace(
          new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'),
          item
        )
      }
    }
    const found = [...inline, ...reachableStrings(resolved, consts)]
    for (const m of resolved.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)) {
      const body = helpers.get(m[1]!)
      if (body === undefined || seen.has(m[1]!) || seen.size > 4) continue
      found.push(...reached(body, -1, new Set([...seen, m[1]!])))
    }
    return found
  }
  for (const { where, expr, at } of paintExpressions(code)) {
    for (const s of reached(expr, at, new Set())) {
      if (namedColour(s)) out.push(`named-colour: ${where} -> '${s}'`)
    }
  }
  for (const [name, literal] of consts) {
    if (!(literal.startsWith('{') || literal.startsWith('['))) continue
    for (const lit of nestedLiterals(literal)) {
      const props = lit.startsWith('{') ? properties(lit) : null
      if (props && [...props.keys()].some((k) => PAINT_KEY_NAME.test(k))) continue
      const values = props ? [...props.values()] : parts(lit.slice(1, -1))
      const named = values.filter((v) => {
        const str = stringValue(v)
        return str !== null && namedColour(str)
      })
      if (named.length === 0) continue
      const paints = values.filter((v) => PAINT_VALUE.test(v.trim()))
      if (named.length + paints.length !== values.length) continue
      if (paints.length > 0 || colourContainerName(name)) {
        for (const v of named) out.push(`named-colour: ${name} -> ${v}`)
      }
    }
  }
  return [...new Set(out)]
}

/** CSS colour functions at a word boundary (`color-mix(` and `label(` do not match). */
export const COLOR_FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/g

export function matchesIn(src: string, re: RegExp): string[] {
  const found = stripComments(src).match(
    new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
  )
  return [...new Set(found ?? [])]
}

/**
 * Full opening-tag text of every JSX element named exactly `tag` (`Tooltip` does not
 * match `TooltipContent`). Tracks `{}` depth and skips quoted/template strings, so a
 * `>` or `=>` inside an expression does not end the tag.
 */
export function openingTags(src: string, tag: string): string[] {
  const out: string[] = []
  const open = new RegExp(`<${tag}(?=[\\s/>])`, 'g')
  for (let m = open.exec(src); m; m = open.exec(src)) {
    const end = jsxTagEnd(src, m.index + m[0].length)
    out.push(src.slice(m.index, end))
    open.lastIndex = end
  }
  return out
}

/**
 * The opening tag of the first element after `from` (the single child of an asChild
 * Card). The search stops at the Card's own `</Card>`: when the next tag is a closing
 * one, the child is an expression (`{children}`, `{render()}`) and there is no element to
 * read, so null is returned instead of an unrelated element after the Card.
 */
export function firstChildTag(src: string, from: number): string | null {
  const m = /<(\/?)([A-Za-z][\w.]*)(?=[\s/>])/.exec(src.slice(from))
  if (!m || m[1]) return null
  return openingTags(src.slice(from + m.index), m[2]!.replace(/\./g, '\\.'))[0] ?? null
}

/**
 * Every `<Card asChild>` in a (comment-stripped) source with the child the scans read:
 * `open` is the Card's opening tag, `child` the first child element's opening tag
 * (`firstChildTag`), or null when the child is an expression. A self-closing
 * `<Card asChild … />` has no child and is not a site. The one walk shared by the C2
 * restated-chrome guard, the C6 card-element set and the C2 positive control.
 */
export function asChildSites(src: string): Array<{ open: string; child: string | null }> {
  const out: Array<{ open: string; child: string | null }> = []
  let from = 0
  for (const open of openingTags(src, 'Card')) {
    from = src.indexOf(open, from) + open.length
    if (!jsxAttributes(open).has('asChild') || open.endsWith('/>')) continue
    out.push({ open, child: firstChildTag(src, from) })
  }
  return out
}

/**
 * Top-level attributes of an opening tag returned by `openingTags`: name -> raw value
 * (`{…}` or `"…"` as written, `true` for a bare attribute). Names inside expressions
 * (`formatter={(label) => …}`) and spreads are not attributes, so they are not returned.
 */
export function jsxAttributes(tag: string): Map<string, string> {
  const out = new Map<string, string>()
  let i = tag.search(/[\s/>]/)
  if (i === -1) return out
  while (i < tag.length) {
    const ch = tag[i]!
    if (/\s/.test(ch)) {
      i++
    } else if (ch === '{') {
      i = closing(tag, i) + 1
    } else if (ch === '/' || ch === '>') {
      break
    } else {
      const name = /^[A-Za-z_$][\w$:.-]*/.exec(tag.slice(i))?.[0]
      if (!name) {
        i++
        continue
      }
      i += name.length
      if (tag[i] !== '=') {
        out.set(name, 'true')
      } else if (tag[i + 1] === '{') {
        const end = closing(tag, i + 1)
        out.set(name, tag.slice(i + 1, end + 1))
        i = end + 1
      } else {
        const q = tag[i + 1]
        const end = q === '"' || q === "'" ? tag.indexOf(q, i + 2) : -1
        // indexOf's -1 used to send i back to 0 and loop forever. Real source always
        // closes its quote, so an unquoted or unterminated value means the tag text was
        // cut wrong: fail the guard loudly instead of returning a partial map.
        if (end === -1) {
          throw new Error(`jsxAttributes: unquoted or unterminated value for ${name} in ${tag}`)
        }
        out.set(name, tag.slice(i + 1, end + 1))
        i = end + 1
      }
    }
  }
  return out
}

const LITERAL = /'[^'\n]*'|"[^"\n]*"|`[^`]*`/g
// A class list is scoped to one `className=...` / `className: ...` value (or a
// `trendClassName: ...` one), one Sonner-style `classNames: { toast: '...' }` map, or one
// cn()/clsx()/cva()/twMerge() call, so classes split across several literals, conditionals
// and ternaries of the same expression are still seen together.
const REGION_START =
  /(?<![\w$])(?:(?:[a-z][\w$]*C|c)lassNames?\s*[=:]\s*|(?:cn|clsx|cva|twMerge)\s*\()/g

function skipString(text: string, i: number): number {
  const quote = text[i]
  let j = i + 1
  while (j < text.length && text[j] !== quote) {
    if (text[j] === '\\') j++
    if (quote !== '`' && text[j] === '\n') return j
    j++
  }
  return j + 1
}

/** End index (exclusive) of the expression that starts at `start`. */
function regionEnd(text: string, start: number, openedParen: boolean): number {
  const first = text[start]
  if (!openedParen && (first === "'" || first === '"' || first === '`')) {
    return skipString(text, start)
  }
  let depth = openedParen ? 1 : 0
  let j = start
  if (!openedParen) {
    if (first !== '{' && first !== '[') return start
    depth = 1
    j++
  }
  while (j < text.length && depth > 0) {
    const ch = text[j]
    if (ch === "'" || ch === '"' || ch === '`') {
      j = skipString(text, j)
      continue
    }
    if (ch === '{' || ch === '(' || ch === '[') depth++
    else if (ch === '}' || ch === ')' || ch === ']') depth--
    j++
  }
  return j
}

/** Each class region's start, its string literals joined, and its source text (`text`). */
export function classRegions(
  text: string
): Array<{ index: number; literals: string; text: string }> {
  const out: Array<{ index: number; literals: string; text: string }> = []
  for (const m of text.matchAll(REGION_START)) {
    const start = (m.index ?? 0) + m[0].length
    const opened = m[0].trimEnd().endsWith('(')
    const end = regionEnd(text, start, opened)
    const region = text.slice(start, end)
    const literals = (region.match(LITERAL) ?? []).join(' ')
    out.push({ index: m.index ?? 0, literals, text: region })
  }
  return out
}

/** The string literals of a region's `literals` (`classRegions`), one entry per literal. */
export function literalsOf(literals: string): string[] {
  return literals.match(LITERAL) ?? []
}

const CONSTANT_START = /^(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=\n]+)?=\s*/gm
/** Any `const`, at any indent and in any case (`navbarClasses`, `alertTypeStyles`). */
const ANY_CONSTANT_START = /^[ \t]*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*/gm

/**
 * Class lists held in module-level SCREAMING_CASE constants: a string or template literal
 * (`export const FIELD_STATE = '...'`) or an object of them (`CONTROL_HOVER = { pill: '...' }`,
 * `as const` or not). `classRegions` never sees these, because the value is not inside a
 * `className` or a cn()/clsx()/cva()/twMerge() call. Same shape as `classRegions`, so the
 * literals go through `classTokenList`. A constant built by a call (`cn(...)`) is already a
 * class region and is skipped here. A quoted object key (`'top-right': '...'`, after `{` or
 * `,` and before `:`) names a variant, not a class, and is not read; a ternary branch
 * (`a ? 'x' : 'y'`) follows `?`, so it is still read. Non-class constants (labels, URLs) yield
 * tokens too; each guard decides which constants it reads.
 *
 * `anyName` widens the match to every `const` of that shape, whatever its case or indent
 * (camelCase and function-local class variables), and to an array of them
 * (`const colors = ['bg-primary', 'bg-secondary']`); `exported` says whether the
 * declaration is exported, so a guard can scope a local name to its own file.
 */
export function constantClassRegions(
  text: string,
  { anyName = false }: { anyName?: boolean } = {}
): Array<{ index: number; name: string; literals: string; exported: boolean }> {
  const out: Array<{ index: number; name: string; literals: string; exported: boolean }> = []
  const opens = anyName ? ["'", '"', '`', '{', '['] : ["'", '"', '`', '{']
  for (const m of text.matchAll(anyName ? ANY_CONSTANT_START : CONSTANT_START)) {
    const start = (m.index ?? 0) + m[0].length
    if (!opens.includes(text[start] ?? '')) continue
    const end = regionEnd(text, start, false)
    const body = text.slice(start, end)
    const literals = [...body.matchAll(LITERAL)]
      .filter(
        (lit) =>
          !(
            /[{,]\s*$/.test(body.slice(0, lit.index)) &&
            /^\s*:/.test(body.slice(lit.index + lit[0].length))
          )
      )
      .map((lit) => lit[0])
      .join(' ')
    out.push({ index: m.index ?? 0, name: m[1]!, literals, exported: /^\s*export\s/.test(m[0]) })
  }
  return out
}

/** A token glued to a following `${` on one of these is the head of a class built from it (`bg-${c}`). */
const PARTIAL_END = /[-/:[(_.=#]$/
/** A token glued to a preceding `}` that starts with one of these is its tail (`${c}-500`). */
const PARTIAL_START = /^[-/:\])_.=]/

/** Class text being read: a top-level literal (`quote` null) or a string inside `${…}` code. */
interface TextFrame {
  kind: 'text'
  quote: string | null
  token: string
  /** `[`/`(` depth inside the current token: a quote there is part of an arbitrary value. */
  depth: number
  /** The token is built from an interpolation and is dropped. */
  tainted: boolean
  /** An interpolation just closed: the next character, if any, is glued to it. */
  afterInterpolation: boolean
}

/**
 * Class tokens of a region's literals (`classRegions`). Whitespace and quotes (`'`, `"`,
 * `` ` ``) delimit tokens, except a quote inside an arbitrary value's `[…]` or `(…)`,
 * which is part of its token (`[&[data-x='a+b']]:h-12`, `content-['a_b']`). A `${…}`
 * interpolation delimits too: its code (identifiers, operators) is not class text, the
 * string literals inside it are read as class text, and the text on either side is
 * split at its boundaries, so `` `px-4 ${big ? 'h-12' : 'rounded-xl'}` `` yields
 * `px-4`, `h-12` and `rounded-xl`, and `` `p-4${a ? ' x' : ''}` `` yields `p-4` and `x`.
 * A token built from an interpolation is dropped: one glued to `${` that ends in a
 * character a class name cannot end with (`bg-${c}`, `bg-primary/${a}`, `md:${x}`), or
 * an interpolation inside a bracket (`w-[${n}px]`), or one glued to a closing `}` that
 * starts with a character a class cannot start with in that position (`${c}-500`,
 * `${v}/50`). Known limit: `${x}-mt-1` (a negative utility glued after an
 * interpolation) is read as a tail and dropped.
 */
export function classTokenList(literals: string): string[] {
  const out: string[] = []
  const text = (quote: string | null): TextFrame => ({
    kind: 'text',
    quote,
    token: '',
    depth: 0,
    tainted: false,
    afterInterpolation: false,
  })
  const stack: Array<TextFrame | { kind: 'code'; braces: number }> = [text(null)]
  const flush = (f: TextFrame) => {
    if (f.token && !f.tainted && !f.token.includes('$')) out.push(f.token)
    f.token = ''
    f.depth = 0
    f.tainted = false
    f.afterInterpolation = false
  }
  for (let i = 0; i < literals.length; i++) {
    const frame = stack[stack.length - 1]!
    const ch = literals[i]!
    if (frame.kind === 'code') {
      if (ch === "'" || ch === '"' || ch === '`') stack.push(text(ch))
      else if (ch === '{') frame.braces++
      else if (ch === '}') {
        if (frame.braces > 0) frame.braces--
        else {
          stack.pop()
          const parent = stack[stack.length - 1] as TextFrame
          parent.afterInterpolation = true
        }
      }
      continue
    }
    if (/\s/.test(ch)) {
      flush(frame)
      continue
    }
    if (/['"`]/.test(ch) && frame.depth === 0) {
      flush(frame)
      if (ch === frame.quote) stack.pop()
      continue
    }
    if (ch === '$' && literals[i + 1] === '{') {
      if (frame.token && frame.depth === 0 && !PARTIAL_END.test(frame.token)) flush(frame)
      else if (frame.token) frame.tainted = true
      frame.afterInterpolation = false
      stack.push({ kind: 'code', braces: 0 })
      i++
      continue
    }
    if (frame.afterInterpolation) {
      if (!frame.token && PARTIAL_START.test(ch)) frame.tainted = true
      frame.afterInterpolation = false
    }
    if (ch === '\\' && i + 1 < literals.length) {
      frame.token += literals[++i]
      continue
    }
    if (ch === '[' || ch === '(') frame.depth++
    else if ((ch === ']' || ch === ')') && frame.depth > 0) frame.depth--
    frame.token += ch
  }
  for (const f of stack) if (f.kind === 'text') flush(f)
  return out
}

/**
 * A class token's variant prefixes and its utility, split at top-level colons only
 * (`md:hover:text-xl` -> md, hover / text-xl; `[&_svg]:size-4` -> [&_svg] / size-4;
 * `bg-[url(a:b)]` is one utility), with the `!` important marker dropped.
 */
export function splitVariants(token: string): { variants: string[]; utility: string } {
  const variants: string[] = []
  let depth = 0
  let last = 0
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === '[' || ch === '(') depth++
    else if (ch === ']' || ch === ')') depth--
    else if (ch === ':' && depth === 0) {
      variants.push(token.slice(last, i))
      last = i + 1
    }
  }
  return { variants, utility: token.slice(last).replace(/^!|!$/g, '') }
}

/**
 * A Tailwind alpha modifier as a percentage: `10` -> 10, `[0.2]` -> 20, `[.05]` -> 5,
 * `[5%]` -> 5. A CSS-variable alpha (`(--a)`) has no readable value: NaN.
 */
export function alphaPercent(alpha: string): number {
  if (!/^(?:\d*\.?\d+|\[\d*\.?\d+%?\])$/.test(alpha)) return Number.NaN
  const bare = alpha.replace(/^\[|\]$/g, '')
  if (bare.endsWith('%')) return Number(bare.slice(0, -1))
  return alpha.startsWith('[') ? Math.min(Number(bare), 1) * 100 : Number(bare)
}

/** Variants that style a pseudo-element or the element's children, not the element's own box. */
const OTHER_BOX_VARIANTS = new Set([
  '*',
  '**',
  'before',
  'after',
  'placeholder',
  'file',
  'marker',
  'selection',
  'first-letter',
  'first-line',
  'backdrop',
  'details-content',
])

/**
 * True when a variant moves the utility onto another box: a named pseudo-element or
 * child variant (`after:`, `file:`, `*:`), or an arbitrary selector whose subject is past
 * a combinator or a `::` pseudo-element (`[&_svg]:`, `[&>li]:`, `[&+p]:`, `[&::after]:`).
 * State and context variants style the element itself and are not other-box:
 * `hover:`, `md:`, `[&:hover]:`, `[.dark_&]:`, `has-[svg]:`, `group-hover:`,
 * `[&:has(>svg)]:` (the parenthesised argument is a condition, not the subject).
 *
 * The arbitrary selector is parsed, not pattern-matched: quoted strings, `(...)`
 * arguments and `[...]` attribute selectors are removed first, so a `_`, `~`, `+` or `>`
 * inside them (`[&[data-x=a_b]]`, `[&[data-a~=b]]`, `[&[data-x='a+b']]`) is not a
 * combinator. A selector list (`[&:hover,&_svg]`) is another box only when every branch
 * is: if any branch targets the element itself, its own style is set.
 */
export function targetsOtherBox(variant: string): boolean {
  if (OTHER_BOX_VARIANTS.has(variant)) return true
  if (!variant.startsWith('[') || !variant.endsWith(']')) return false
  let selector = variant.slice(1, -1).replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, '')
  for (let prev = ''; prev !== selector; ) {
    prev = selector
    selector = selector.replace(/\([^()]*\)|\[[^[\]]*\]/g, '')
  }
  return selector.split(',').every((branch) => {
    const amp = branch.lastIndexOf('&')
    return amp !== -1 && /[_>~+]|::/.test(branch.slice(amp + 1))
  })
}

/**
 * The utilities a token list renders on the element's own screen box: every token except
 * `print:` ones and those whose variant targets another box (`targetsOtherBox`), variant
 * prefixes stripped. Only print has a documented reason to restyle a heading or a
 * control (the résumé print styles); `md:text-6xl` or `md:rounded-lg` is the same drift
 * as the unprefixed class (D-02, D-04). `[&_svg]:h-4`, `file:rounded-md` and
 * `placeholder:text-sm` style an icon, the file button and the placeholder text, so they
 * are not the element's height, radius or size.
 */
export function screenTokens(tokens: string[]): string[] {
  return tokens.flatMap((t) => {
    const { variants, utility } = splitVariants(t)
    return variants.includes('print') || variants.some(targetsOtherBox) ? [] : [utility]
  })
}
