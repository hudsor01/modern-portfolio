// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { __unstable__loadDesignSystem } from 'tailwindcss'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  classRegions,
  classTokenList,
  rel,
  stripComments,
  walk,
} from '../../lib/__tests__/source-scan'

/**
 * Every class token written in src generates CSS. `icon-sm` (four blog-post icons fell back
 * to lucide's 24px) and `text-size-xs` (the tag-count chip rendered 14px, not the 12px
 * floor) looked like utilities, generated nothing, and passed every other check.
 *
 * Tailwind itself decides: the design system compiled from globals.css (the same @theme,
 * @utility and @custom-variant rules the build uses) maps each token to its CSS, or to
 * null when it would generate nothing. A token passes when Tailwind generates it, when it
 * is a plain class selector in a src stylesheet (`.hover-lift`, `.blog-content`), or when it
 * is a Tailwind marker (`group/name`, `peer/name`) or a listed selector hook.
 *
 * Not checked: bare words with no `-`, `:`, `/`, `[` or `(` (cva variant names such as
 * `sm` and `pill`, compared strings, the `group`/`peer` markers), and classes assembled by
 * interpolation, which the token reader drops.
 *
 * KNOWN_DEAD is a ratchet of tokens that already generated nothing before this guard: it
 * must equal the dead set exactly, so it can only shrink (remove the token and its row) and
 * a new dead token fails.
 */

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const GLOBALS = join(SRC, 'app', 'globals.css')

const WHY =
  'this class generates no CSS: use a real utility (see globals.css @theme / @utility), or define the class in a src stylesheet'

/** Class names a non-Tailwind consumer reads (a selector hook, not styling). */
const SELECTOR_HOOKS: Record<string, string> = {
  'recharts-pie-label-text':
    "Recharts' own label class, kept on the custom pie label; read by e2e/chart-colors.spec.ts and pie-label.test.tsx",
}

/** Dead before this guard, per file. Only shrinks. */
const KNOWN_DEAD: Record<string, string[]> = {
  // No @tailwindcss/typography plugin is installed (Phase 25 review A, IN-03).
  'src/app/blog/_components/blog-post-article.tsx': [
    'hover:prose-a:underline',
    'prose-a:no-underline',
    'prose-a:text-primary',
    'prose-blockquote:bg-primary/5',
    'prose-blockquote:border-l-primary',
    'prose-blockquote:text-muted-foreground',
    'prose-code:bg-muted',
    'prose-code:px-1.5',
    'prose-code:py-0.5',
    'prose-code:rounded',
    'prose-code:text-accent-text',
    'prose-headings:font-bold',
    'prose-headings:text-foreground',
    'prose-img:rounded-lg',
    'prose-img:shadow-lg',
    'prose-lg',
    'prose-li:text-muted-foreground',
    'prose-ol:text-muted-foreground',
    'prose-p:leading-relaxed',
    'prose-p:text-muted-foreground',
    'prose-strong:font-semibold',
    'prose-strong:text-foreground',
    'prose-ul:text-muted-foreground',
  ],
  'src/app/projects/[slug]/_components/project-detail-client-boundary.tsx': ['prose-gray'],
  'src/components/about/personal-info.tsx': ['prose-lg'],
  // No tw-animate-css / tailwindcss-animate is installed: the open/close animations never ran.
  'src/components/ui/select.tsx': [
    'data-[side=bottom]:slide-in-from-top-2',
    'data-[side=left]:slide-in-from-right-2',
    'data-[side=right]:slide-in-from-left-2',
    'data-[side=top]:slide-in-from-bottom-2',
    'data-[state=closed]:animate-out',
    'data-[state=closed]:fade-out-0',
    'data-[state=closed]:zoom-out-95',
    'data-[state=open]:animate-in',
    'data-[state=open]:fade-in-0',
    'data-[state=open]:zoom-in-95',
  ],
  // No --animate-blink in @theme; the component has no consumer.
  'src/components/ui/typing-animation.tsx': ['animate-blink'],
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : cssFiles(full)
    return name.endsWith('.css') ? [full] : []
  })
}

/** Plain class selectors defined in src stylesheets. */
const PLAIN_CLASSES = new Set(
  cssFiles(SRC).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]!)
  )
)

const MARKER = /^(?:group|peer)\/[\w-]+$/
/** A bare word: no separator Tailwind utilities or variants carry. */
const BARE_WORD = /^[^-:/[(]+$/

type Generates = (tokens: string[]) => (string | null)[]

let generates: Generates

beforeAll(async () => {
  const design = await __unstable__loadDesignSystem(readFileSync(GLOBALS, 'utf8'), {
    base: dirname(GLOBALS),
    loadStylesheet: async (id, from) => {
      const path =
        id === 'tailwindcss' ? join(ROOT, 'node_modules/tailwindcss/index.css') : resolve(from, id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  generates = (tokens) => design.candidatesToCss(tokens)
})

/** Tokens that generate nothing, as `path token`, sorted and de-duplicated. */
function dead(files: Array<{ path: string; source: string }>): string[] {
  const perFile = files.map(({ path, source }) => ({
    path,
    tokens: [
      ...new Set(classRegions(stripComments(source)).flatMap((r) => classTokenList(r.literals))),
    ].filter(
      (t) =>
        !BARE_WORD.test(t) && !MARKER.test(t) && !PLAIN_CLASSES.has(t) && !(t in SELECTOR_HOOKS)
    ),
  }))
  const all = [...new Set(perFile.flatMap((f) => f.tokens))]
  const css = generates(all)
  const missing = new Set(all.filter((_, i) => !css[i]))
  return perFile
    .flatMap(({ path, tokens }) => tokens.filter((t) => missing.has(t)).map((t) => `${path} ${t}`))
    .sort()
}

const scanned = () =>
  walk('src')
    .map((f) => ({ path: rel(f), source: readFileSync(f, 'utf8') }))
    .filter((s) => !/(?:__tests__\/|\.test\.tsx?$)/.test(s.path))

const at = 'src/components/x.tsx'
const one = (classes: string) => [{ path: at, source: `<i className="${classes}" />` }]

describe('every class token generates CSS', () => {
  it('src has no dead class token beyond the KNOWN_DEAD ratchet, and the ratchet is exact', () => {
    const known = Object.entries(KNOWN_DEAD)
      .flatMap(([path, tokens]) => tokens.map((t) => `${path} ${t}`))
      .sort()
    expect(dead(scanned()), WHY).toEqual(known)
  })

  it('the selector hooks are still written in src', () => {
    const text = scanned()
      .map((s) => s.source)
      .join('\n')
    for (const hook of Object.keys(SELECTOR_HOOKS)) expect(text, hook).toContain(hook)
  })

  describe('seeded negatives (each is reported)', () => {
    for (const token of [
      'icon-sm',
      'text-size-xs',
      'hover:icon-sm',
      'md:text-size-xs',
      'size-icon-sm',
      'text-sz-xs',
      'flexx-1',
    ]) {
      it(token, () => {
        expect(dead(one(`p-2 ${token}`))).toEqual([`${at} ${token}`])
      })
    }
  })

  describe('positive controls (left alone)', () => {
    for (const classes of [
      'size-4 text-xs',
      'size-(--icon-size-sm)',
      'h-control-sm rounded-control',
      'hover:text-primary focus-visible:translate-x-[-2px]',
      'text-(length:--font-size-sm)',
      'hover-lift blog-content',
      'group group/field',
      'recharts-pie-label-text',
    ]) {
      it(classes, () => {
        expect(dead(one(classes))).toEqual([])
      })
    }
  })
})
