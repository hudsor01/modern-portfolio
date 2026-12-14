// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { __unstable__loadDesignSystem } from 'tailwindcss'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  classRegions,
  classTokenList,
  constantClassRegions,
  scannedSources,
  stripComments,
} from '../../lib/__tests__/source-scan'
import {
  LINK_HIT_AREA,
  LINK_HIT_AREA_PHONE,
  WORDMARK_HIT_AREA_PHONE,
} from '../../components/ui/control'
import { stripCssComments, tailwindStylesheetLoader } from './css-rules'

/**
 * Every class token written in src generates CSS. `icon-sm` (four blog-post icons fell back
 * to lucide's 24px) and `text-size-xs` (the tag-count chip rendered 14px, not the 12px
 * floor) looked like utilities, generated nothing, and passed every other check.
 *
 * Tailwind itself decides: the design system compiled from globals.css (the same @theme,
 * @utility and @custom-variant rules the build uses) maps each token to its CSS, or to
 * null when it would generate nothing. A token passes when Tailwind generates it, when it
 * is a plain class selector in a src stylesheet (`.hover-lift`, `.blog-content`), when it
 * is a Tailwind marker (`group`, `group/name`, `peer/name`) or a listed selector hook, or
 * when it is a bare word NON_CLASS_WORDS lists for that file.
 *
 * Read: every class region (`className`, a `*ClassName` field such as `trendClassName`,
 * Sonner's `classNames` map, cn()/clsx()/cva()/twMerge()) and every class constant: a
 * `const` of any case and at any indent, holding a string, template, object or array of
 * them, whose name a class region reads as code (`CONTROL_HOVER`, `SECTION_RHYTHM`,
 * `navbarClasses`, `variantClasses[variant]`, `${alertTypeStyles[t]}`, `${colors[i]}`).
 * An exported constant counts when any file's region reads it, a local one only when its
 * own file's does. Shared constants are the strings every consumer composes, so a typo
 * there ships to every consumer.
 *
 * Single-word tokens are checked like any other (`flexx`, `hiden` fail). A class region
 * also holds the strings its expression compares or passes on (`variant === 'default'`,
 * `controlVariants({ size: 'md' })`); those words are NON_CLASS_WORDS, pinned per file
 * with a reason, and each row must still be read and still generate nothing.
 *
 * Not checked (each shape, with every src site of it today):
 * - Classes assembled by interpolation, which the token reader drops (`bg-${c}`).
 * - A class list a region reaches only through another binding, so no region names the
 *   constant that holds it:
 *   - an alias: `const styles = variantStyles[variant]`, then `styles.bg`
 *     (projects/shared/result-card.tsx);
 *   - a constant whose value is an expression, not a literal: `const className = variant
 *     === 'card' ? '...' : '...'` (ProjectPreviewLegend in projects/project-preview.tsx);
 *   - a helper's return value: `getGridClasses(columns)` returning `gridClasses[cols]`
 *     (projects/metrics-grid.tsx), `barColor(score)` / `badgeColor(score)`
 *     (tools/revops-maturity-scorecard);
 *   - a field of a mapped data record: `WHAT_I_BRING[].color`, read as `${item.color}`
 *     (about/what-i-bring.tsx).
 *
 * There is no ratchet: src has no dead class token, so any dead token fails.
 */

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const GLOBALS = join(SRC, 'app', 'globals.css')

const WHY =
  'this class generates no CSS: use a real utility (see globals.css @theme / @utility), or define the class in a src stylesheet'

/** Class names a selector reads instead of a stylesheet (a hook, not styling). */
const SELECTOR_HOOKS: Record<string, string> = {
  'recharts-pie-label-text':
    "Recharts' own label class, kept on the custom pie label; read by e2e/chart-colors.spec.ts and pie-label.test.tsx",
  'recharts-legend-wrapper':
    "Recharts' own legend wrapper class, kept on the radar's DefaultLegendContent wrapper (OperationalMetricsChart.tsx); read by e2e/chart-colors.spec.ts",
  'recharts-polar-angle-axis-tick-value':
    "Recharts' own angle-tick class, kept on PolarWordTick (polar-ticks.tsx); read by e2e/chart-colors.spec.ts",
  'recharts-polar-radius-axis-tick-value':
    "Recharts' own radius-tick class, kept on PolarRadiusTick (polar-ticks.tsx); read by e2e/chart-colors.spec.ts",
  toaster:
    "the Sonner toaster's own class, read by the group-[.toaster]: variants on each toast in toaster.tsx",
  toast:
    "the Sonner toast's own class (toastOptions.classNames.toast), read by the group-[.toast]: variants on its description and buttons in toaster.tsx",
}

const CVA_SIZE = 'a cva size variant value (controlVariants / buttonVariants / CHART_BOX key)'

/**
 * Bare words a class region reads that are not classes, and the only files they may appear
 * in. Each is a variant value passed to a cva() function or a lookup, or a string the
 * region's expression compares; none is applied as a class.
 */
const NON_CLASS_WORDS: Record<string, { files: string[]; why: string }> = {
  Certified: {
    files: ['src/app/projects/partner-performance/_components/TopPerformersTab.tsx'],
    why: "compared: partner.tier === 'Certified' picks the badge classes",
  },
  auto: {
    files: ['src/components/ui/chart-container.tsx'],
    why: "compared: size === 'auto' skips the CHART_BOX lookup",
  },
  control: {
    files: ['src/components/ui/control.ts'],
    why: "controlVariants shape variant value (defaultVariants shape: 'control')",
  },
  current: {
    files: ['src/app/blog/_components/blog-list.tsx'],
    why: 'paginationLinkClass kind argument',
  },
  dashed: {
    files: ['src/components/ui/chart.tsx'],
    why: "compared: the tooltip indicator === 'dashed'",
  },
  default: {
    files: [
      'src/components/ui/badge.tsx',
      'src/components/ui/button.tsx',
      'src/components/ui/card.tsx',
    ],
    why: 'cva variant value (defaultVariants / variant comparisons)',
  },
  derived: {
    files: ['src/components/projects/shared/data-provenance.tsx'],
    why: "compared: the provenance variant === 'derived'",
  },
  dot: {
    files: ['src/components/ui/chart.tsx'],
    why: "compared: the tooltip indicator === 'dot'",
  },
  interactive: {
    files: ['src/components/ui/card.tsx'],
    why: "cardVariants variant value (lift ? 'interactive' : variant)",
  },
  lg: {
    files: [
      'src/app/resume/_components/pdf-viewer.tsx',
      'src/components/contact/contact-form.tsx',
      'src/components/layout/navbar.tsx',
      'src/components/projects/case-study-footer.tsx',
      'src/components/tools/tool-card.tsx',
      'src/components/ui/button.tsx',
      'src/components/ui/chart-container.tsx',
      'src/components/ui/control.ts',
    ],
    why: CVA_SIZE,
  },
  line: {
    files: ['src/components/ui/chart.tsx'],
    why: "compared: the tooltip indicator === 'line'",
  },
  md: {
    files: [
      'src/app/blog/_components/blog-list.tsx',
      'src/app/blog/_components/blog-tag-filter.tsx',
      'src/app/tools/pipeline-coverage-calculator/_components/pipeline-coverage-calculator.tsx',
      'src/components/ui/button.tsx',
      'src/components/ui/control.ts',
      'src/components/ui/input.tsx',
      'src/components/ui/section-card.tsx',
      'src/components/ui/select.tsx',
      'src/lib/blog-pagination.ts',
    ],
    why: CVA_SIZE,
  },
  min: {
    files: [
      'src/components/layout/navbar.tsx',
      'src/components/projects/case-study-footer.tsx',
      'src/components/tools/tool-card.tsx',
      'src/components/ui/control.ts',
    ],
    why: "controlVariants fit variant value (fit: 'min')",
  },
  neutral: {
    files: ['src/components/ui/metric-card.tsx'],
    why: "trend direction value ('up' | 'down' | 'neutral') compared in the region",
  },
  page: {
    files: ['src/app/blog/_components/blog-list.tsx'],
    why: "paginationLinkClass kind argument and aria-current='page'",
  },
  pill: {
    files: [
      'src/app/blog/_components/blog-tag-filter.tsx',
      'src/app/tools/pipeline-coverage-calculator/_components/pipeline-coverage-calculator.tsx',
    ],
    why: "controlVariants shape variant value (shape: 'pill')",
  },
  popper: {
    files: ['src/components/ui/select.tsx'],
    why: "compared: position === 'popper'",
  },
  primary: {
    files: [
      'src/components/projects/shared/feature-list-grid.tsx',
      'src/components/ui/metric-card.tsx',
    ],
    why: "variant value: METRIC_TINT[variant ?? 'primary'], stat.variant === 'primary'",
  },
  sm: {
    files: [
      'src/app/blog/_components/blog-list.tsx',
      'src/app/tools/pipeline-coverage-calculator/_components/pipeline-coverage-calculator.tsx',
      'src/components/layout/navbar.tsx',
      'src/components/navigation/back-button.tsx',
      'src/components/ui/button.tsx',
      'src/components/ui/control.ts',
    ],
    why: CVA_SIZE,
  },
  stacked: {
    files: ['src/components/ui/card.tsx'],
    why: "cardVariants padding variant value (padding: 'stacked')",
  },
  step: {
    files: ['src/app/blog/_components/blog-list.tsx'],
    why: 'paginationLinkClass kind argument',
  },
  vertical: {
    files: ['src/components/ui/field.tsx'],
    why: "fieldVariants orientation variant value (orientation: 'vertical')",
  },
}

/** True when a bare word is listed for this file. */
const nonClassWord = (path: string, token: string) =>
  Object.hasOwn(NON_CLASS_WORDS, token) && NON_CLASS_WORDS[token]!.files.includes(path)

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : cssFiles(full)
    return name.endsWith('.css') ? [full] : []
  })
}

/**
 * The class selectors a stylesheet defines. Comments go first (a comment's prose would
 * otherwise define `g` from "e.g." and `ts` from "*.ts"), then quoted strings (`@source`
 * paths, `url('./x.woff2')`); comments before strings, so an apostrophe in a comment never
 * opens a string.
 */
function plainClasses(css: string): string[] {
  const code = stripCssComments(css).replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""')
  return [...code.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]!)
}

/** Plain class selectors defined in src stylesheets. */
const PLAIN_CLASSES = new Set(
  cssFiles(SRC).flatMap((file) => plainClasses(readFileSync(file, 'utf8')))
)

/**
 * Tailwind's marker classes: `group` / `peer` (and their named forms) generate no CSS
 * themselves; they mark the element the `group-*` / `peer-*` variants read.
 */
const MARKER = /^(?:group|peer)(?:\/[\w-]+)?$/

type Generates = (tokens: string[]) => (string | null)[]

let generates: Generates

beforeAll(async () => {
  const design = await __unstable__loadDesignSystem(readFileSync(GLOBALS, 'utf8'), {
    base: dirname(GLOBALS),
    loadStylesheet: tailwindStylesheetLoader(ROOT),
  })
  generates = (tokens) => design.candidatesToCss(tokens)
})

/** Skips the `'` / `"` string at `i`; a line break ends it. Returns the index after it. */
function skipQuoted(text: string, i: number): number {
  const quote = text[i]
  let j = i + 1
  while (j < text.length && text[j] !== quote && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1
  return j + 1
}

/**
 * A class region's code: quoted strings and template text blanked, `${…}` code kept. A
 * constant is read where its name is code (`className={navbarClasses}`,
 * `` `border ${alertTypeStyles[t]}` ``), never where it is a word in a class string (a
 * local `grid` is not read by `className="grid gap-2"`).
 */
function regionCode(text: string): string {
  let out = ''
  let i = 0
  const code = (inInterpolation: boolean) => {
    let depth = 0
    while (i < text.length) {
      const ch = text[i]!
      if (ch === "'" || ch === '"') {
        i = skipQuoted(text, i)
        out += ' '
        continue
      }
      if (ch === '`') {
        i++
        template()
        out += ' '
        continue
      }
      if (inInterpolation && ch === '{') depth++
      if (inInterpolation && ch === '}' && depth-- === 0) {
        i++
        return
      }
      out += ch
      i++
    }
  }
  const template = () => {
    while (i < text.length) {
      const ch = text[i]!
      if (ch === '\\') i += 2
      else if (ch === '`') return void i++
      else if (ch === '$' && text[i + 1] === '{') {
        i += 2
        out += ' '
        code(true)
        out += ' '
      } else i++
    }
  }
  code(false)
  return out
}

/**
 * The class constants of a file set: constants (`constantClassRegions`, any case, at any
 * indent) whose name is read as code inside a class region (`regionCode`). An exported
 * constant may be read by a region in any file in the set (`className={SECTION_RHYTHM.top}`,
 * `cn(PAGE_LINK, CONTROL_HOVER.pill)`, `alertTypeStyles[alert.type]`); one that is not
 * exported only by a region in its own file (`className={navbarClasses}`,
 * `variantClasses[variant]`), so a local `size` in one file is not read by `size` in
 * another. Constants never read as classes (labels, URLs, regex sources, CSS variable
 * names) are not class lists.
 */
function classConstants(codes: Array<{ path: string; code: string }>) {
  const ownCode = new Map(
    codes.map(({ path, code }) => [
      path,
      classRegions(code)
        .map((r) => regionCode(r.text))
        .join('\n'),
    ])
  )
  const allCode = [...ownCode.values()].join('\n')
  return (path: string, code: string) =>
    constantClassRegions(code, { anyName: true }).filter((c) =>
      new RegExp(`(?<![\\w$.])${c.name.replace(/\$/g, '\\$')}(?![\\w$])`).test(
        c.exported ? allCode : (ownCode.get(path) ?? '')
      )
    )
}

/** Every class token each file reads (class regions and class constants), de-duplicated. */
function tokensByFile(
  files: Array<{ path: string; source: string }>
): Array<{ path: string; tokens: string[] }> {
  const codes = files.map(({ path, source }) => ({ path, code: stripComments(source) }))
  const constantsOf = classConstants(codes)
  return codes.map(({ path, code }) => ({
    path,
    tokens: [
      ...new Set(
        [...classRegions(code), ...constantsOf(path, code)].flatMap((r) =>
          classTokenList(r.literals)
        )
      ),
    ],
  }))
}

/** Tokens that generate nothing, as `path token`, sorted and de-duplicated. */
function dead(files: Array<{ path: string; source: string }>): string[] {
  const perFile = tokensByFile(files).map(({ path, tokens }) => ({
    path,
    tokens: tokens.filter(
      (t) =>
        !MARKER.test(t) &&
        !PLAIN_CLASSES.has(t) &&
        !Object.hasOwn(SELECTOR_HOOKS, t) &&
        !nonClassWord(path, t)
    ),
  }))
  const all = [...new Set(perFile.flatMap((f) => f.tokens))]
  const css = generates(all)
  const missing = new Set(all.filter((_, i) => !css[i]))
  return perFile
    .flatMap(({ path, tokens }) => tokens.filter((t) => missing.has(t)).map((t) => `${path} ${t}`))
    .sort()
}

/**
 * SELECTOR_HOOKS rows no file applies as a class token. A substring would not do:
 * `toaster` is also in the import path `@/components/ui/toaster` and in every
 * `group-[.toaster]:` variant, which stay when the hook class itself is removed.
 */
function staleHooks(files: Array<{ path: string; source: string }>): string[] {
  const read = new Set(tokensByFile(files).flatMap((f) => f.tokens))
  return Object.keys(SELECTOR_HOOKS)
    .filter((hook) => !read.has(hook))
    .sort()
}

const at = 'src/components/x.tsx'
const one = (classes: string) => [{ path: at, source: `<i className="${classes}" />` }]

describe('every class token generates CSS', () => {
  it('LINK_HIT_AREA compiles to a padding extension cancelled by an equal negative margin (HDR-03, D-09)', () => {
    expect(LINK_HIT_AREA).toBe(
      'inline-flex items-center py-[calc((var(--hit-target)-1lh)/2)] my-[calc((1lh-var(--hit-target))/2)]'
    )
    const css = generates(LINK_HIT_AREA.split(' ')).join('\n')
    // The sign is the contract: padding adds (target - 1lh) / 2, margin removes the same.
    expect(css).toContain('padding-block: calc((var(--hit-target) - 1lh) / 2)')
    expect(css).toContain('margin-block: calc((1lh - var(--hit-target)) / 2)')
    expect(css).toContain('display: inline-flex')
    expect(css).toContain('align-items: center')
  })

  it('the phone hit areas are LINK_HIT_AREA behind max-md: (A11Y-10, D-01)', () => {
    expect(LINK_HIT_AREA_PHONE).toBe(
      'max-md:inline-flex max-md:items-center max-md:py-[calc((var(--hit-target)-1lh)/2)] max-md:my-[calc((1lh-var(--hit-target))/2)]'
    )
    expect(LINK_HIT_AREA_PHONE).toBe(
      LINK_HIT_AREA.split(' ')
        .map((t) => `max-md:${t}`)
        .join(' ')
    )
    expect(WORDMARK_HIT_AREA_PHONE).toBe(
      'max-md:flex max-md:w-fit max-md:py-[calc((var(--hit-target)-1lh)/2)] max-md:my-[calc((1lh-var(--hit-target))/2)]'
    )
    expect(WORDMARK_HIT_AREA_PHONE.split(' ').slice(-2)).toEqual(
      LINK_HIT_AREA.split(' ')
        .slice(-2)
        .map((t) => `max-md:${t}`)
    )
    for (const [constant, display] of [
      [LINK_HIT_AREA_PHONE, 'display: inline-flex'],
      [WORDMARK_HIT_AREA_PHONE, 'display: flex'],
    ] as const) {
      const css = generates(constant.split(' ')).join('\n')
      expect(css).toContain('@media (width < 48rem)')
      expect(css).toContain('padding-block: calc((var(--hit-target) - 1lh) / 2)')
      expect(css).toContain('margin-block: calc((1lh - var(--hit-target)) / 2)')
      expect(css).toContain(display)
    }
    expect(generates(LINK_HIT_AREA_PHONE.split(' ')).join('\n')).toContain('align-items: center')
    expect(generates(WORDMARK_HIT_AREA_PHONE.split(' ')).join('\n')).toContain('width: fit-content')
  })

  it('src has no dead class token', () => {
    expect(dead(scannedSources()), WHY).toEqual([])
  })

  it('every selector hook is still applied as a class in src', () => {
    expect(staleHooks(scannedSources()), 'drop the stale SELECTOR_HOOKS row').toEqual([])
  })

  it('a selector hook only named by an import path and group-[.x]: variants is stale (IN-02)', () => {
    const source = [
      `import { Toaster } from '@/components/ui/toaster'`,
      `<Sonner className="group print:hidden" toastOptions={{ classNames: {`,
      `  toast: 'group-[.toaster]:bg-background',`,
      `  description: 'group-[.toast]:text-muted-foreground',`,
      `} }} />`,
      `<text className="recharts-pie-label-text" />`,
      `<div className="recharts-legend-wrapper" />`,
      `<text className="recharts-polar-angle-axis-tick-value" />`,
      `<text className="recharts-polar-radius-axis-tick-value" />`,
    ].join('\n')
    expect(staleHooks([{ path: at, source }])).toEqual(['toast', 'toaster'])
  })

  it('every NON_CLASS_WORDS row is still read in its file and still generates nothing', () => {
    const read = new Map(tokensByFile(scannedSources()).map(({ path, tokens }) => [path, tokens]))
    const words = Object.keys(NON_CLASS_WORDS)
    const css = generates(words)
    words.forEach((word, i) => {
      expect(css[i], `${word} generates CSS: drop its NON_CLASS_WORDS row`).toBeFalsy()
      for (const file of NON_CLASS_WORDS[word]!.files) {
        expect(
          read.get(file) ?? [],
          `${file} no longer reads ${word}: drop it from the row`
        ).toContain(word)
      }
    })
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
      'flexx',
      'hiden',
      'relatve',
      'uppercse',
      'prose',
      'prose-lg',
      'data-[state=open]:animate-in',
      'animate-blink',
    ]) {
      it(token, () => {
        expect(dead(one(`p-2 ${token}`))).toEqual([`${at} ${token}`])
      })
    }

    it('a NON_CLASS_WORDS word in a file its row does not list', () => {
      expect(dead(one('p-2 md'))).toEqual([`${at} md`])
    })

    it('a bare word compared in a region of a file not listed for it', () => {
      const source = `<i className={cn('p-2', v === 'default' && 'font-bold')} />`
      expect(dead([{ path: at, source }])).toEqual([`${at} default`])
    })
  })

  describe('stylesheet classes (IN-03): only selectors define a class', () => {
    it('a class named only in a comment is not defined', () => {
      const css =
        '/* `.text-size-xs` was removed, e.g. in *.ts files */\n.hover-lift { color: red }'
      expect(plainClasses(css)).toEqual(['hover-lift'])
    })

    it('a class-like word inside a quoted string is not defined', () => {
      const css = `@source "../components/x.tsx";\n@font-face { src: url('./font.woff2') }\n.a { content: ".b" }`
      expect(plainClasses(css)).toEqual(['a'])
    })

    it('an apostrophe in a comment does not swallow the next selector', () => {
      expect(plainClasses("/* Recharts' own */\n.c { color: red }")).toEqual(['c'])
    })

    it('words from the src stylesheet comments and strings are not defined classes', () => {
      for (const word of ['g', 'test', 'ts', 'tsx', 'js', 'pdf', 'txt', 'woff2', '__tests__']) {
        expect(PLAIN_CLASSES.has(word), word).toBe(false)
      }
    })

    it('the src stylesheet classes are still read', () => {
      for (const cls of ['blog-content', 'hover-lift', 'look-h2', 'typography-small']) {
        expect(PLAIN_CLASSES.has(cls), cls).toBe(true)
      }
    })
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
      'flex hidden relative uppercase truncate italic',
      'toaster',
      'toast',
      'recharts-pie-label-text',
      'recharts-legend-wrapper',
      'recharts-polar-angle-axis-tick-value',
      'recharts-polar-radius-axis-tick-value',
    ]) {
      it(classes, () => {
        expect(dead(one(classes))).toEqual([])
      })
    }
  })

  describe('class constants (WR-01)', () => {
    const control = 'src/components/ui/control.ts'
    const consumer = 'src/components/y.tsx'

    it('reads every class constant in src: the role constants and the rhythm are scanned', () => {
      const codes = scannedSources().map(({ path, source }) => ({
        path,
        code: stripComments(source),
      }))
      const constantsOf = classConstants(codes)
      const names = codes.flatMap(({ path, code }) =>
        constantsOf(path, code).map((c) => `${path} ${c.name}`)
      )
      for (const name of [
        'src/components/ui/control.ts CONTROL_HOVER',
        'src/components/ui/control.ts FIELD_STATE',
        'src/components/ui/control.ts FOCUS_PROXY',
        'src/lib/section-rhythm.ts SECTION_RHYTHM',
        'src/lib/blog-list.ts CATEGORY_CHIP_CLASSES',
        'src/components/layout/navbar.tsx navbarClasses',
        'src/components/ui/skeleton.tsx variantClasses',
        'src/app/projects/revenue-operations-center/data/constants.ts alertTypeStyles',
        'src/app/projects/deal-funnel/_components/VelocityChart.tsx colors',
      ]) {
        expect(names, name).toContain(name)
      }
    })

    it('reads the Sonner classNames map and *ClassName data fields', () => {
      const read = new Map(tokensByFile(scannedSources()).map(({ path, tokens }) => [path, tokens]))
      expect(read.get('src/components/ui/toaster.tsx')).toEqual(
        expect.arrayContaining(['toast', 'group-[.toast]:text-muted-foreground'])
      )
      expect(read.get('src/app/projects/customer-lifetime-value/data/constants.ts')).toEqual(
        expect.arrayContaining(['text-secondary', 'text-accent-text'])
      )
    })

    it('a dead token in a function-local camelCase class variable is reported', () => {
      const source = `function N() {\n  const navbarClasses =\n    'fixed top-0 backdrop-blur-smm'\n  return <header className={navbarClasses} />\n}`
      expect(dead([{ path: at, source }])).toEqual([`${at} backdrop-blur-smm`])
    })

    it('a dead token in an exported lookup read by an interpolated className elsewhere is reported', () => {
      expect(
        dead([
          {
            path: control,
            source: `export const alertTypeStyles = {\n  info: 'bg-primary/20 text-primry',\n}`,
          },
          {
            path: consumer,
            source: `<div className={\`flex p-4 \${alertTypeStyles[alert.type]}\`} />`,
          },
        ])
      ).toEqual([`${control} text-primry`])
    })

    it('a dead token in an array of class strings is reported', () => {
      const source = `const colors = ['bg-primary', 'bg-secundary']\n<i className={\`\${colors[i % colors.length]} h-3\`} />`
      expect(dead([{ path: at, source }])).toEqual([`${at} bg-secundary`])
    })

    it('a dead token in a Sonner classNames map is reported', () => {
      const source = `<Sonner toastOptions={{ classNames: { description: 'group-[.toast]:text-mutd' } }} />`
      expect(dead([{ path: at, source }])).toEqual([`${at} group-[.toast]:text-mutd`])
    })

    it('a dead token in a *ClassName data field is reported', () => {
      const source = `export const rows = [{ metric: 'Churn', trendClassName: 'text-primry' }]`
      expect(dead([{ path: at, source }])).toEqual([`${at} text-primry`])
    })

    it('a local constant is not read by a same-named reference in another file', () => {
      expect(
        dead([
          { path: control, source: `const size = { md: 'Medium Size' }` },
          { path: consumer, source: `<i className={cn('p-2', size.md)} />` },
        ])
      ).toEqual([])
    })

    it('a constant named by a word inside a class string is not read', () => {
      const source = `const grid = { label: 'Revenue Grid' }\n<i className="grid gap-2" />`
      expect(dead([{ path: at, source }])).toEqual([])
    })

    it('a dead token in a string constant read by a className is reported', () => {
      const source = `export const X_CLASSES = 'p-2 hover:text-primay'\n<i className={X_CLASSES} />`
      expect(dead([{ path: at, source }])).toEqual([`${at} hover:text-primay`])
    })

    it('a dead token in a const object read by cn() in another file is reported', () => {
      expect(
        dead([
          {
            path: control,
            source: `export const CONTROL_HOVER = {\n  pill: 'hover:border-primary/40 icon-sm',\n} as const`,
          },
          { path: consumer, source: `<a className={cn('p-2', CONTROL_HOVER.pill)} />` },
        ])
      ).toEqual([`${control} icon-sm`])
    })

    it('a dead token in a ternary branch of a const object is reported', () => {
      const source = `const SIZE = { md: on ? 'w-64' : 'w-sixty' }\n<i className={SIZE.md} />`
      expect(dead([{ path: at, source }])).toEqual([`${at} w-sixty`])
    })

    it('quoted object keys and constants never read as classes are left alone', () => {
      const source = [
        `const POSITION = { 'top-right': 'top-1/4 -right-32', 'bottom-left': 'bottom-1/3' }`,
        `const SITE_ORIGIN = 'https://example.invalid'`,
        `const TITLE = 'Pipeline Coverage Calculator by Win-Rate'`,
        `<i className={cn(POSITION[p])} />`,
      ].join('\n')
      expect(dead([{ path: at, source }])).toEqual([])
    })
  })
})
