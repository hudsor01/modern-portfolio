import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * Shared source-scan primitives for the hex / colour-function guards.
 * Not collected by vitest (no `.test.` in the name).
 */

const SKIP_DIRS = new Set(['__tests__', 'node_modules'])

/** Absolute paths of .ts/.tsx files under a repo-relative file or directory. */
export function walk(root: string): string[] {
  const abs = join(process.cwd(), root)
  if (!statSync(abs).isDirectory()) return [abs]
  const out: string[] = []
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) {
        if (!SKIP_DIRS.has(name)) visit(full)
      } else if (/\.(ts|tsx)$/.test(name)) {
        out.push(full)
      }
    }
  }
  visit(abs)
  return out
}

export function rel(file: string): string {
  return relative(process.cwd(), file)
}

/** Lexer frame: code, a template literal, a JSX tag, or JSX children text. */
type Frame =
  | { kind: 'js'; depth: number }
  | { kind: 'template' }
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

export interface Lexed {
  /** The source with comments removed; strings, templates, regexes and JSX text kept. */
  code: string
  /** 1-based lines where a `'`/`"` string in code ran into a line break (lexer out of sync). */
  desyncs: number[]
  /** True when the lexer ended back in top-level code (every JSX element, template and brace closed). */
  balanced: boolean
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
        return
      }
      out += ch
      i++
      if (ch === quote) return
    }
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
      out += ch
      i++
      stack.push({ kind: 'template' })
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
  return { code: out, desyncs, balanced: stack.length === 1 && root.depth === 0 }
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
export const PAINT_STRING = new RegExp(
  `(?<![\\w[-])${PAINT_KEY}(?:=\\{?\\s*|\\s*:\\s*)(${STRING})`,
  'g'
)

/**
 * True when a quoted paint value only names tokens: `var(--…)`, `url(#…)`, `none`,
 * `currentColor`, `inherit`, or color-mix()/gradients built from those (and
 * `transparent` inside them). Template interpolations count as references.
 */
export function tokenOnlyPaint(quoted: string): boolean {
  const raw = quoted.slice(1, -1)
  const v = raw.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '').trim()
  if (v === '' || /^(?:none|currentColor|inherit)$/.test(v)) return true
  if (!/var\(|url\(/.test(v) && v === raw.trim()) return false
  const rest = v
    .replace(/var\(--[\w-]+\)/g, '')
    .replace(/url\(\s*['"]?#[\w-]+['"]?\s*\)/g, '')
    .replace(/\b(?:color-mix|(?:repeating-)?(?:linear|radial|conic)-gradient)\(/g, '(')
    .replace(/\bin\s+(?:oklch|oklab|srgb|srgb-linear|lab|lch|hsl|hwb)\b/g, '')
    .replace(/\bto\s+(?:top|bottom|left|right)(?:\s+(?:top|bottom|left|right))?/g, '')
    .replace(/\b(?:transparent|circle|ellipse|at|center|top|bottom|left|right)\b/g, '')
    .replace(/-?\d*\.?\d+(?:deg|turn|rad|%|px|rem|em)?/g, '')
  return /^[\s(),]*$/.test(rest)
}

/** CSS named colours (and `transparent`), for shorthand values such as `border: '1px solid red'`. */
const NAMED_COLOURS =
  'aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|transparent|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen'

/** A named colour inside a border/outline/shadow shorthand string. */
export const SHORTHAND_NAMED_COLOUR = new RegExp(
  `(?<![\\w-])(?:border(?:Top|Right|Bottom|Left|Block|Inline)?|outline|boxShadow|textShadow)\\s*:\\s*(?:"[^"]*|'[^']*|\`[^\`]*)(?<![\\w-])(?:${NAMED_COLOURS})(?![\\w-])`,
  'g'
)

/** `rule: match` for every literal paint in `src` (comments stripped by the caller or here). */
export function paintLiterals(src: string): string[] {
  const clean = stripComments(src)
  const out: string[] = []
  for (const m of clean.matchAll(PAINT_STRING)) {
    if (!tokenOnlyPaint(m[1]!)) out.push(`paint-literal: ${m[0]}`)
  }
  for (const m of clean.matchAll(SHORTHAND_NAMED_COLOUR)) out.push(`named-colour: ${m[0]}`)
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
    let i = m.index + m[0].length
    let depth = 0
    let quote: string | null = null
    for (; i < src.length; i++) {
      const ch = src[i]!
      if (quote) {
        if (ch === '\\') i++
        else if (ch === quote) quote = null
        continue
      }
      if (ch === '"' || ch === "'" || ch === '`') quote = ch
      else if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === '>' && depth === 0) break
    }
    out.push(src.slice(m.index, i + 1))
    open.lastIndex = i
  }
  return out
}

/** Index of the `}` that closes the `{` at `start`, skipping quoted and template strings. */
function closingBrace(src: string, start: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = start; i < src.length; i++) {
    const ch = src[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i
  }
  return src.length - 1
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
      i = closingBrace(tag, i) + 1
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
        const end = closingBrace(tag, i + 1)
        out.set(name, tag.slice(i + 1, end + 1))
        i = end + 1
      } else {
        const q = tag[i + 1]!
        const end = tag.indexOf(q, i + 2)
        out.set(name, tag.slice(i + 1, end + 1))
        i = end + 1
      }
    }
  }
  return out
}
