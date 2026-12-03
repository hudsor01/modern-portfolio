/**
 * Shared CSS rule reader for the globals.css guards (cascade, transitions, units,
 * root size). Source-level on purpose: it reads the CSS the repo writes, not what
 * Tailwind compiles, so `@theme`, `@utility` and `@layer` blocks stay visible.
 * Not collected by vitest (no `.test.` in the name).
 */
import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { filesUnder } from '../../lib/__tests__/source-scan'

/** Absolute paths of the .css files under repo-relative directory `root`. */
export function cssFiles(root: string): string[] {
  return filesUnder(root, /\.css$/)
}

/** `path: offender` for every offender `scan` reports in a .css file under `root`. */
export function cssFileOffenders(root: string, scan: (css: string) => string[]): string[] {
  return cssFiles(root).flatMap((file) =>
    scan(readFileSync(file, 'utf8')).map((o) => `${relative(process.cwd(), file)}: ${o}`)
  )
}

/** The `loadStylesheet` hook Tailwind's compiler and design system need to resolve `@import`s from `root`. */
export function tailwindStylesheetLoader(root: string) {
  return async (id: string, from: string) => {
    const path =
      id === 'tailwindcss' ? join(root, 'node_modules/tailwindcss/index.css') : resolve(from, id)
    return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
  }
}

interface Rule {
  selector: string
  body: string
  /** enclosing at-rule preludes (empty = top level) */
  parents: string[]
}

interface Declaration {
  property: string
  value: string
  /** enclosing at-rule preludes and selectors in order, ending with the block's own head */
  context: string[]
}

export function stripCssComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

export function parse(source: string): Rule[] {
  const rules: Rule[] = []
  const walk = (text: string, parents: string[]) => {
    let i = 0
    while (i < text.length) {
      const open = text.indexOf('{', i)
      const semi = text.indexOf(';', i)
      if (open === -1) return
      if (semi !== -1 && semi < open) {
        i = semi + 1
        continue
      }
      const close = closeOf(text, open)
      const head = text.slice(i, open).trim()
      const body = text.slice(open + 1, close)
      if (head.startsWith('@')) walk(body, [...parents, head])
      else rules.push({ selector: head, body, parents })
      i = close + 1
    }
  }
  walk(source, [])
  return rules
}

/** Index of the `}` matching the `{` at `open`. */
function closeOf(text: string, open: number): number {
  let depth = 1
  let j = open + 1
  while (j < text.length && depth > 0) {
    if (text[j] === '{') depth++
    else if (text[j] === '}') depth--
    j++
  }
  return j - 1
}

/**
 * Every declaration in the source, at any nesting depth, with the chain of
 * at-rules and selectors it sits in. A block's own declarations are reported
 * with that block's context; nested blocks are reported separately.
 */
export function declarations(source: string): Declaration[] {
  const out: Declaration[] = []
  const walk = (text: string, context: string[]) => {
    let buf = ''
    let parens = 0
    let quote = ''
    const flush = () => {
      const statement = buf.trim()
      buf = ''
      if (statement === '' || statement.startsWith('@') || context.length === 0) return
      const colon = statement.indexOf(':')
      if (colon === -1) return
      out.push({
        property: statement.slice(0, colon).trim(),
        value: statement
          .slice(colon + 1)
          .replace(/\s+/g, ' ')
          .trim(),
        context,
      })
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i] as string
      if (quote !== '') {
        buf += c
        if (c === quote) quote = ''
        continue
      }
      if (c === '"' || c === "'") {
        quote = c
        buf += c
      } else if (c === '(') {
        parens++
        buf += c
      } else if (c === ')') {
        parens--
        buf += c
      } else if (c === '{' && parens === 0) {
        const close = closeOf(text, i)
        const head = buf.replace(/\s+/g, ' ').trim()
        buf = ''
        walk(text.slice(i + 1, close), [...context, head])
        i = close
      } else if (c === ';' && parens === 0) {
        flush()
      } else {
        buf += c
      }
    }
    flush()
  }
  walk(source, [])
  return out
}
