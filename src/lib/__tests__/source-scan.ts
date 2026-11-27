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

/** Removes `//` and block comments; quoted string contents are left intact. */
export function stripComments(src: string): string {
  let out = ''
  let i = 0
  let quote: string | null = null
  while (i < src.length) {
    const ch = src[i]!
    const next = src[i + 1]
    if (quote) {
      out += ch
      if (ch === '\\' && next !== undefined) {
        out += next
        i += 2
        continue
      }
      if (ch === quote) quote = null
      i++
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      out += ch
      i++
    } else if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i++
    } else if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2)
      i = end === -1 ? src.length : end + 2
    } else {
      out += ch
      i++
    }
  }
  return out
}

/** A quoted hex colour, or a bare 6/8-digit hex token. `url(#id)` is not matched. */
export const HEX_LITERAL =
  /(?<=['"`])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?=['"`])|(?<![\w&'"`(])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6})(?![\w-])/g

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
