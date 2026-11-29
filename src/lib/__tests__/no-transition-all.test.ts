// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { declarations, parse, stripCssComments } from '../../app/__tests__/css-rules'
import {
  classRegions,
  classTokenList,
  jsxAttributes,
  lex,
  openingTags,
  rel,
  screenTokens,
  stripComments,
  walk,
} from './source-scan'

/**
 * MECH-01: nothing animates "all". Controls ease an explicit property list
 * (`--control-transition-property`, one custom property in `:root`) and every utility
 * names what it animates. Guards: G1 the raw token anywhere in src/e2e (comments, tests and
 * specs included: Tailwind scans production src only, see tailwind-sources.test.ts, so G1 is
 * what keeps the token out of the rest), G2 inline styles, G3 CSS declarations, G4 two
 * transition utilities in one class string, G5 the unlayered control rules, their order
 * against the reduced-motion copy and the pinned list, G6 no --transition-* custom
 * properties, G7 no transition timing utility on an anchor (the unlayered rule beats it).
 *
 * Fixtures are built by concatenation from ALL so this file never contains the token.
 */
const ALL = 'all'

/** The list `--control-transition-property` must hold, exactly (order is not pinned). */
const CONTROL_PROPERTIES = [
  'color',
  'background-color',
  'border-color',
  'border-radius',
  'outline-color',
  'outline-width',
  'outline-offset',
  'text-decoration-color',
  'text-decoration-thickness',
  'fill',
  'stroke',
  'opacity',
  'box-shadow',
  'transform',
  'translate',
  'scale',
  'rotate',
]

const GROUP_SELECTOR =
  'a, button, input[type="button"], input[type="submit"], input[type="reset"], label[for], .hover-lift'
/** Anchors and buttons share one unlayered rule, so a link eases exactly as a button does. */
const ANCHOR_BUTTON_SELECTOR = 'a, button'
/** The unlayered field rule; its reduced-motion copy is a rule of its own. */
const FIELD_SELECTOR = 'input, textarea, select'
const REDUCED = '@media (prefers-reduced-motion: reduce)'

/** The bare or prefixed utility, or `all` anywhere in an arbitrary `transition-[…]` list. */
const RAW_TOKEN = new RegExp(
  `(?<![\\w-])transition-(?:${ALL}(?![\\w-])|\\[[^\\]]*?(?<![a-zA-Z-])${ALL}(?![a-zA-Z-]))`
)
const ARBITRARY_PROPERTY = new RegExp(
  `\\[transition(?:-property)?:[^\\]]*?(?<![a-zA-Z-])${ALL}(?![a-zA-Z-])`
)
const UTILITY = /^transition(?:-(?:colors|opacity|shadow|transform|none)|-\[[^\]]+\])?$/
const IMPLICIT_ALL_KEYWORDS = new Set([
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'linear',
  'step-start',
  'step-end',
  'allow-discrete',
  'normal',
])
const RAW_EXTENSIONS = /\.(ts|tsx|js|mjs|cjs|css|md|mdx|json)$/

/** Every file under repo-relative roots, __tests__ included, node_modules skipped. */
function files(roots: string[], extension: RegExp): string[] {
  const out: string[] = []
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules') continue
      const full = join(dir, name)
      if (statSync(full).isDirectory()) visit(full)
      else if (extension.test(name)) out.push(full)
    }
  }
  for (const root of roots) visit(join(process.cwd(), root))
  return out
}

/** G1: 1-based lines of the raw token or an arbitrary-property equivalent. */
function rawTokenLines(text: string): number[] {
  const lines: number[] = []
  text.split('\n').forEach((line, i) => {
    if (RAW_TOKEN.test(line) || ARBITRARY_PROPERTY.test(line)) lines.push(i + 1)
  })
  return lines
}

function topLevelItems(value: string): string[] {
  const items: string[] = []
  let depth = 0
  let current = ''
  for (const c of value) {
    if (c === '(') depth++
    if (c === ')') depth--
    if (c === ',' && depth === 0) {
      items.push(current.trim())
      current = ''
    } else current += c
  }
  items.push(current.trim())
  return items.filter((item) => item !== '')
}

function firstToken(item: string): string {
  let depth = 0
  let token = ''
  for (const c of item) {
    if (c === '(') depth++
    if (c === ')') depth--
    if (/\s/.test(c) && depth === 0) break
    token += c
  }
  return token.toLowerCase()
}

/** Shorthand check: an item that does not start with a property name animates all. */
function implicitAll(value: string): boolean {
  return topLevelItems(value).some((item) => {
    const token = firstToken(item)
    if (token === 'none') return false
    return (
      token === ALL ||
      /^[\d.]/.test(token) ||
      /^(?:var|cubic-bezier|steps|linear)\(/.test(token) ||
      IMPLICIT_ALL_KEYWORDS.has(token)
    )
  })
}

function propertyListHasAll(value: string): boolean {
  return topLevelItems(value).some((item) => item.toLowerCase() === ALL)
}

/** G2: inline `transition:` / `transitionProperty:` string values in TS/TSX code. */
function inlineStyleOffenders(src: string): string[] {
  const code = lex(src).code
  const offenders: string[] = []
  for (const m of code.matchAll(
    /\b(transition|transitionProperty)\s*:\s*(['"`])((?:(?!\2)[^\\])*)\2/g
  )) {
    const [, key, , value] = m as unknown as [string, string, string, string]
    const bad = key === 'transition' ? implicitAll(value) : propertyListHasAll(value)
    if (bad) offenders.push(m[0])
  }
  return offenders
}

/** G3: transition declarations in CSS that animate all. */
function cssOffenders(css: string): string[] {
  const offenders: string[] = []
  for (const d of declarations(stripCssComments(css))) {
    if (d.property === 'transition' && implicitAll(d.value))
      offenders.push(`${d.property}: ${d.value}`)
    if (d.property === 'transition-property' && propertyListHasAll(d.value))
      offenders.push(`${d.property}: ${d.value}`)
  }
  return offenders
}

/** G4: class strings holding two or more unprefixed transition utilities. */
function conflictingStrings(src: string): string[] {
  return lex(src).strings.filter(
    (s) =>
      s.split(/\s+/).filter((token) => UTILITY.test(token.replace(/^['"`]|['"`]$/g, ''))).length >=
      2
  )
}

/** Selectors of a list, top-level commas only (`:is(a, b)` stays one selector). */
function selectorList(selector: string): string[] {
  return topLevelItems(selector.replace(/\s+/g, ' '))
}

/**
 * The last compound of a selector (its subject), split at top-level combinators;
 * brackets, parentheses and quotes are respected.
 */
function subjectCompound(selector: string): string {
  let depth = 0
  let quote = ''
  let start = 0
  const s = selector.trim()
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string
    if (quote !== '') {
      if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (depth === 0 && /[\s>+~]/.test(c)) start = i + 1
  }
  return s.slice(start)
}

/** The selector's subject is an `a` element itself (`a`, `nav a`, `a:hover`, `.x > a[href]`), not a pseudo-element. */
function targetsAnchor(selector: string): boolean {
  const compound = subjectCompound(selector)
  return /^a(?![\w-])/i.test(compound) && !compound.includes('::')
}

/** At-rule preludes that put a rule in a cascade layer (Tailwind's @utility included). */
const layered = (parents: string[]) => parents.some((p) => /^@(?:layer|utility)\b/.test(p))

/** G5: problems with the unlayered control rules and the pinned property list. */
function controlRuleProblems(source: string): string[] {
  const css = stripCssComments(source)
  const decls = declarations(css)
  const rules = parse(css)
  const problems: string[] = []
  const own = (context: string[]) => {
    const map = new Map<string, string>()
    for (const d of decls) {
      if (d.context.length === context.length && d.context.every((c, i) => c === context[i]))
        map.set(d.property, d.value)
    }
    return map
  }
  const topLevel = (selector: string) =>
    rules.some((r) => r.parents.length === 0 && r.selector.replace(/\s+/g, ' ').trim() === selector)
  const pinned: [string, string, string][] = [
    [GROUP_SELECTOR, 'var(--motion-duration-normal)', 'var(--motion-ease-in-out)'],
    [ANCHOR_BUTTON_SELECTOR, 'var(--motion-duration-normal)', 'var(--motion-ease-out)'],
    [FIELD_SELECTOR, 'var(--motion-duration-normal)', 'var(--motion-ease-out)'],
  ]
  for (const [selector, duration, timing] of pinned) {
    if (!topLevel(selector)) {
      problems.push(`${selector}: no unlayered rule`)
      continue
    }
    const d = own([selector])
    if (d.get('transition-property') !== 'var(--control-transition-property)')
      problems.push(`${selector}: transition-property is ${d.get('transition-property')}`)
    if (d.get('transition-duration') !== duration)
      problems.push(`${selector}: transition-duration is ${d.get('transition-duration')}`)
    if (d.get('transition-timing-function') !== timing)
      problems.push(
        `${selector}: transition-timing-function is ${d.get('transition-timing-function')}`
      )
    if (d.get('transition-delay') !== '0s')
      problems.push(`${selector}: transition-delay is ${d.get('transition-delay')}`)
    if (d.get('transition-behavior') !== 'normal')
      problems.push(`${selector}: transition-behavior is ${d.get('transition-behavior')}`)
    if (d.has('transition')) problems.push(`${selector}: declares the transition shorthand`)
  }
  // Any other unlayered rule (top level or inside @media/@supports) whose subject is an
  // anchor and that sets a transition longhand or the shorthand would re-split anchors
  // from buttons. The group and its reduced-motion copy are the only exceptions.
  for (const r of rules) {
    if (layered(r.parents)) continue
    const selector = r.selector.replace(/\s+/g, ' ').trim()
    if (
      r.parents.length === 0 &&
      (selector === GROUP_SELECTOR || selector === ANCHOR_BUTTON_SELECTOR)
    )
      continue
    if (r.parents.length === 1 && r.parents[0] === REDUCED && selector === GROUP_SELECTOR) continue
    if (!selectorList(selector).some(targetsAnchor)) continue
    for (const property of own([...r.parents, r.selector]).keys()) {
      if (property === 'transition' || property.startsWith('transition-'))
        problems.push(`a: separate rule ${selector} sets ${property}`)
    }
  }
  const list = own([':root']).get('--control-transition-property')
  if (list === undefined) problems.push(':root: no --control-transition-property')
  else {
    const names = list.split(',').map((n) => n.trim())
    const missing = CONTROL_PROPERTIES.filter((n) => !names.includes(n))
    const extra = names.filter((n) => !CONTROL_PROPERTIES.includes(n))
    if (missing.length > 0) problems.push(`list lacks ${missing.join(', ')}`)
    if (extra.length > 0) problems.push(`list has unexpected ${extra.join(', ')}`)
    if (names.some((n) => /^border-(?:top|bottom)-(?:left|right)-radius$/.test(n)))
      problems.push('list names a border-*-radius longhand instead of border-radius')
  }
  if (own([REDUCED, GROUP_SELECTOR]).get('transition') !== 'none')
    problems.push('reduced-motion copy of the group no longer declares transition: none')
  if (own([REDUCED, FIELD_SELECTOR]).get('transition') !== 'none')
    problems.push('reduced-motion copy of the fields no longer declares transition: none')
  // Each reduced-motion copy shares specificity with the unlayered rule it overrides
  // (the group's `a`/`button` entries with `a, button`; the fields with the field rule),
  // so it only wins when it comes after that rule in source order.
  const index = (match: (r: (typeof rules)[number]) => boolean) => {
    let found = -1
    rules.forEach((r, i) => {
      if (match(r)) found = i
    })
    return found
  }
  const at = (parents: string[], selector: string) =>
    index(
      (r) =>
        r.parents.length === parents.length &&
        r.parents.every((p, i) => p === parents[i]) &&
        r.selector.replace(/\s+/g, ' ').trim() === selector
    )
  const pairs: [string, string, string][] = [
    ['group', GROUP_SELECTOR, ANCHOR_BUTTON_SELECTOR],
    ['fields', FIELD_SELECTOR, FIELD_SELECTOR],
  ]
  for (const [label, copySelector, controlSelector] of pairs) {
    const copy = at([REDUCED], copySelector)
    const control = at([], controlSelector)
    if (copy !== -1 && control !== -1 && copy < control)
      problems.push(`reduced-motion copy of the ${label} comes before ${controlSelector}`)
  }
  return problems
}

/** G6: `--transition-*` custom properties declared in CSS. */
function deadTokens(css: string): string[] {
  return declarations(stripCssComments(css))
    .filter((d) => d.property.startsWith('--transition-'))
    .map((d) => d.property)
}

/** JSX elements that render an anchor: raw `<a>`, next/link and the two anchor components. */
const ANCHOR_TAGS = ['a', 'Link', 'BackButton', 'BreadcrumbLink'] as const
/** Utilities the unlayered `a, button` rule overrides: transition list, duration, easing, delay. */
const TIMING_UTILITY = /^(?:transition(?:-.+)?|duration-.+|ease-.+|delay-.+)$/

/** An animation utility: its element runs a keyframe animation. */
const ANIMATE_UTILITY = /^animate-.+$/
/** Exactly the unlayered `.duration-*` classes in globals.css that set animation-duration. */
const ANIMATION_DURATION_CLASS = /^duration-(?:300|500|700)$/

/** The screen class tokens of every JSX anchor in a source, one entry per opening tag. */
function anchorClassTokens(src: string): { name: string; tokens: string[] }[] {
  const code = stripComments(src)
  return ANCHOR_TAGS.flatMap((name) =>
    openingTags(code, name).flatMap((tag) => {
      const value = jsxAttributes(tag).get('className')
      if (!value) return []
      // A cn() inside className is read both as the className region and as the call.
      const tokens = new Set(
        classRegions(`className=${value}`).flatMap((r) => classTokenList(r.literals))
      )
      return [{ name, tokens: screenTokens([...tokens]) }]
    })
  )
}

/**
 * G7: transition timing utilities in the className of a JSX anchor. The unlayered
 * `a, button` rule beats every layered utility, so they never apply. Tokens whose variant
 * styles another box (`[&_svg]:transition-transform`) are not the anchor's and are kept.
 *
 * One exception: `duration-300`, `duration-500` or `duration-700` on an anchor that also
 * carries an `animate-*` class is live. globals.css defines unlayered
 * `.duration-300/500/700 { animation-duration }` rules, which set the animation's
 * duration, a property the `a, button` rule never touches. Any other `duration-*`
 * (Tailwind's own, transition-duration only) is still dead there and is reported.
 * The set is pinned to globals.css below.
 */
function anchorTimingUtilities(src: string): string[] {
  return anchorClassTokens(src).flatMap(({ name, tokens }) => {
    const animates = tokens.some((t) => ANIMATE_UTILITY.test(t))
    return tokens
      .filter((t) => TIMING_UTILITY.test(t) && !(animates && ANIMATION_DURATION_CLASS.test(t)))
      .map((t) => `<${name}> ${t}`)
  })
}

/** Component files whose anchors lost timing utilities in Phase 25.1 (WR-05). */
const EDITED_ANCHOR_FILES = [
  'src/app/blog/_components/blog-post-layout.tsx',
  'src/app/blog/category/[slug]/page.tsx',
  'src/app/projects/[slug]/_components/project-detail-client-boundary.tsx',
  'src/app/resume/_components/HeroHeader.tsx',
  'src/app/resume/resume-viewer.tsx',
  'src/components/about/personal-info.tsx',
  'src/components/contact/contact-info.tsx',
  'src/components/contact/featured-projects.tsx',
  'src/components/layout/footer.tsx',
  'src/components/layout/navbar.tsx',
  'src/components/navigation/back-button.tsx',
  'src/components/navigation/navigation-breadcrumbs.tsx',
  'src/components/projects/case-study-footer.tsx',
  'src/components/tools/tool-card.tsx',
  'src/components/ui/breadcrumb.tsx',
]

const GOOD_CSS = `
:root { --control-transition-property: ${CONTROL_PROPERTIES.join(', ')}; }
${GROUP_SELECTOR} {
  transition-property: var(--control-transition-property);
  transition-duration: var(--motion-duration-normal);
  transition-timing-function: var(--motion-ease-in-out);
  transition-delay: 0s;
  transition-behavior: normal;
}
a,
button {
  transition-property: var(--control-transition-property);
  transition-duration: var(--motion-duration-normal);
  transition-timing-function: var(--motion-ease-out);
  transition-delay: 0s;
  transition-behavior: normal;
}
input, textarea, select {
  transition-property: var(--control-transition-property);
  transition-duration: var(--motion-duration-normal);
  transition-timing-function: var(--motion-ease-out);
  transition-delay: 0s;
  transition-behavior: normal;
}
@media (prefers-reduced-motion: reduce) { ${GROUP_SELECTOR} { transition: none; animation: none; } input, textarea, select { transition: none; } }
`

describe('G1 raw token', () => {
  it('flags the token bare, prefixed, bracketed and as an arbitrary property', () => {
    expect(rawTokenLines(`<a className="p-2 transition-${ALL}">`)).toEqual([1])
    expect(rawTokenLines(`<a className="hover:transition-${ALL}">`)).toEqual([1])
    expect(rawTokenLines(`<a className="transition-[${ALL}]">`)).toEqual([1])
    expect(rawTokenLines(`<a className="transition-[${ALL}_1s]">`)).toEqual([1])
    expect(rawTokenLines(`<a className="[transition:${ALL}_1s]">`)).toEqual([1])
    expect(rawTokenLines(`<a className="[transition-property:opacity,${ALL}]">`)).toEqual([1])
    expect(rawTokenLines(`<a className="transition-[color,${ALL}]">`)).toEqual([1])
    expect(rawTokenLines(`<a className="md:transition-[opacity,${ALL}_1s]">`)).toEqual([1])
  })

  it('does not flag lookalikes', () => {
    expect(rawTokenLines('<a className="transition-' + 'allow-x">')).toEqual([])
    expect(rawTokenLines('<a className="transition-colors transition-[width,opacity]">')).toEqual(
      []
    )
    expect(rawTokenLines('<a className="[transition:opacity_1s]">')).toEqual([])
    expect(rawTokenLines('<a className="transition-[width,' + 'allow-x]">')).toEqual([])
  })

  it('finds none in src or e2e (comments, tests and specs included)', () => {
    const offenders = files(['src', 'e2e'], RAW_EXTENSIONS).flatMap((file) => {
      const text = readFileSync(file, 'utf8')
      return rawTokenLines(text).map((line) => `${relative(process.cwd(), file)}:${line}`)
    })
    expect(offenders).toEqual([])
  })
})

describe('G2 inline styles', () => {
  it('flags an all item, an implicit all and a transitionProperty all', () => {
    expect(inlineStyleOffenders(`const s = { transition: '${ALL} 0.3s' }`)).toHaveLength(1)
    expect(inlineStyleOffenders("const s = { transition: '0.3s ease' }")).toHaveLength(1)
    expect(inlineStyleOffenders(`const s = { transitionProperty: '${ALL}' }`)).toHaveLength(1)
  })

  it('passes a named property', () => {
    expect(inlineStyleOffenders("const s = { transition: 'width 0.3s' }")).toEqual([])
    expect(inlineStyleOffenders("const s = { transitionDuration: '0.3s' }")).toEqual([])
  })

  it('finds none in src', () => {
    const offenders = walk('src').flatMap((file) =>
      inlineStyleOffenders(readFileSync(file, 'utf8')).map((o) => `${rel(file)}: ${o}`)
    )
    expect(offenders).toEqual([])
  })
})

describe('G3 CSS declarations', () => {
  it('flags an all item, a bare var() and a property list with all', () => {
    expect(cssOffenders(`a { transition: opacity 1s, ${ALL} 2s }`)).toHaveLength(1)
    expect(cssOffenders('a { transition: var(--x) }')).toHaveLength(1)
    expect(cssOffenders(`a { transition-property: ${ALL} }`)).toHaveLength(1)
  })

  it('passes none and a named property', () => {
    expect(cssOffenders('a { transition: none }')).toEqual([])
    expect(cssOffenders('b { transition: color var(--x) var(--y) }')).toEqual([])
  })

  it('finds none in src CSS', () => {
    const offenders = files(['src'], /\.css$/).flatMap((file) =>
      cssOffenders(readFileSync(file, 'utf8')).map((o) => `${relative(process.cwd(), file)}: ${o}`)
    )
    expect(offenders).toEqual([])
  })
})

describe('G4 conflicting utilities', () => {
  it('flags a string with two unprefixed transition utilities', () => {
    expect(conflictingStrings("const c = 'p-2 transition transition-colors'")).toHaveLength(1)
  })

  it('passes a prefixed second utility', () => {
    expect(
      conflictingStrings("const c = 'transition-colors motion-reduce:transition-none'")
    ).toEqual([])
  })

  it('finds none in src', () => {
    const offenders = walk('src').flatMap((file) =>
      conflictingStrings(readFileSync(file, 'utf8')).map((s) => `${rel(file)}: ${s}`)
    )
    expect(offenders).toEqual([])
  })
})

describe('G5 control rules and list', () => {
  it('accepts the pinned shape', () => {
    expect(controlRuleProblems(GOOD_CSS)).toEqual([])
  })

  it('rejects a button rule on the wrong easing', () => {
    const bad = GOOD_CSS.replace(
      /(button \{[^}]*transition-timing-function: )var\(--motion-ease-out\)/,
      '$1var(--motion-ease-in-out)'
    )
    expect(controlRuleProblems(bad)).toEqual([
      'a, button: transition-timing-function is var(--motion-ease-in-out)',
    ])
  })

  it('rejects a changed duration and a reintroduced shorthand', () => {
    const slow = GOOD_CSS.replace(
      /(button \{[^}]*transition-duration: )var\(--motion-duration-normal\)/,
      '$1150ms'
    )
    expect(controlRuleProblems(slow)).toEqual(['a, button: transition-duration is 150ms'])
    const shorthand = GOOD_CSS.replace(
      /(input, textarea, select \{)/,
      `$1 transition: ${ALL} 300ms;`
    )
    expect(controlRuleProblems(shorthand)).toEqual([
      'input, textarea, select: declares the transition shorthand',
    ])
  })

  it('rejects a control rule that no longer resets delay or transition-behavior', () => {
    const noDelay = GOOD_CSS.replace(/(button \{[^}]*?)\s+transition-delay: 0s;\n/, '$1')
    expect(controlRuleProblems(noDelay)).toEqual(['a, button: transition-delay is undefined'])
    const discrete = GOOD_CSS.replace(
      /(input, textarea, select \{[^}]*transition-behavior: )normal/,
      '$1allow-discrete'
    )
    expect(controlRuleProblems(discrete)).toEqual([
      'input, textarea, select: transition-behavior is allow-discrete',
    ])
  })

  it('rejects a list that lacks text-decoration-thickness', () => {
    const bad = GOOD_CSS.replace('text-decoration-thickness, ', '')
    expect(controlRuleProblems(bad)).toEqual(['list lacks text-decoration-thickness'])
  })

  it('rejects a border-top-left-radius longhand in place of border-radius', () => {
    const bad = GOOD_CSS.replace('border-radius', 'border-top-left-radius')
    expect(controlRuleProblems(bad)).toEqual([
      'list lacks border-radius',
      'list has unexpected border-top-left-radius',
      'list names a border-*-radius longhand instead of border-radius',
    ])
  })

  it('rejects a separate unlayered a rule that resets the anchor list', () => {
    const shorthand = `${GOOD_CSS}\na { transition: color 1s }`
    expect(controlRuleProblems(shorthand)).toEqual(['a: separate rule a sets transition'])
    const longhand = `${GOOD_CSS}\na { transition-property: color }`
    expect(controlRuleProblems(longhand)).toEqual(['a: separate rule a sets transition-property'])
  })

  it('rejects any unlayered rule whose subject is an anchor and that sets a transition', () => {
    const cases: [string, string][] = [
      ['nav a { transition-duration: 150ms }', 'a: separate rule nav a sets transition-duration'],
      ['a:hover { transition: color 1s }', 'a: separate rule a:hover sets transition'],
      [
        '.x > a[href] { transition-property: color }',
        'a: separate rule .x > a[href] sets transition-property',
      ],
      [
        '.footer a, p { transition-timing-function: linear }',
        'a: separate rule .footer a, p sets transition-timing-function',
      ],
      [
        '@media (hover: hover) { .x a { transition-delay: 1s } }',
        'a: separate rule .x a sets transition-delay',
      ],
    ]
    for (const [rule, problem] of cases) {
      expect(controlRuleProblems(`${GOOD_CSS}\n${rule}`)).toEqual([problem])
    }
  })

  it('passes anchor rules that set no transition, pseudo-elements and non-anchor subjects', () => {
    for (const rule of [
      '.blog-content a { color: red }',
      'a::after { transition: opacity 1s }',
      'a span { transition: opacity 1s }',
      'nav a > svg { transition-property: transform }',
      '.abbr { transition-property: color }',
      '@layer utilities { nav a { transition-duration: 150ms } }',
    ]) {
      expect(controlRuleProblems(`${GOOD_CSS}\n${rule}`)).toEqual([])
    }
  })

  it('rejects a reduced-motion copy that comes before the rule it overrides', () => {
    const copy = `${REDUCED} { ${GROUP_SELECTOR} { transition: none; animation: none; } input, textarea, select { transition: none; } }`
    expect(GOOD_CSS).toContain(copy)
    const early = GOOD_CSS.replace(`\n${copy}`, '').replace('a,\nbutton {', `${copy}\na,\nbutton {`)
    expect(controlRuleProblems(early)).toEqual([
      'reduced-motion copy of the group comes before a, button',
      'reduced-motion copy of the fields comes before input, textarea, select',
    ])
    const between = GOOD_CSS.replace(`\n${copy}`, '').replace(
      'input, textarea, select {',
      `${copy}\ninput, textarea, select {`
    )
    expect(controlRuleProblems(between)).toEqual([
      'reduced-motion copy of the fields comes before input, textarea, select',
    ])
  })

  it('rejects a reduced-motion block that no longer covers the fields', () => {
    const bad = GOOD_CSS.replace(' input, textarea, select { transition: none; }', '')
    expect(bad).not.toBe(GOOD_CSS)
    expect(controlRuleProblems(bad)).toEqual([
      'reduced-motion copy of the fields no longer declares transition: none',
    ])
  })

  it('rejects a shared rule that lost its a, button selector', () => {
    const bad = GOOD_CSS.replace('a,\nbutton {', 'button {')
    expect(controlRuleProblems(bad)).toEqual(['a, button: no unlayered rule'])
  })

  it('accepts a layered anchor rule that sets no transition', () => {
    const layered = `${GOOD_CSS}\n@layer utilities { .blog-content a { color: red } }`
    expect(controlRuleProblems(layered)).toEqual([])
  })

  it('rejects a reduced-motion group that stopped declaring none', () => {
    const bad = GOOD_CSS.replace('transition: none;', 'transition-duration: 0s;')
    expect(controlRuleProblems(bad)).toEqual([
      'reduced-motion copy of the group no longer declares transition: none',
    ])
  })

  it('holds for globals.css', () => {
    const source = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    expect(controlRuleProblems(source)).toEqual([])
    expect(source).toContain('text-decoration-thickness')
    expect(source).toContain('border-radius,')
  })
})

describe('G6 no --transition-* custom properties', () => {
  it('flags a --transition-* custom property', () => {
    expect(deadTokens('@theme { --transition-base: 300ms ease; --radius-x: 0; }')).toEqual([
      '--transition-base',
    ])
  })

  it('finds none in src CSS', () => {
    const offenders = files(['src'], /\.css$/).flatMap((file) =>
      deadTokens(readFileSync(file, 'utf8')).map((p) => `${relative(process.cwd(), file)}: ${p}`)
    )
    expect(offenders).toEqual([])
  })
})

describe('G7 no transition timing utility on an anchor', () => {
  it('flags transition, duration, easing and delay utilities on anchor elements', () => {
    const src = [
      '<a href="/x" className="text-sm transition-colors duration-150 ease-out">x</a>',
      '<Link href="/y" className={cn("hover:underline", on && "transition delay-75")}>y</Link>',
      '<BackButton href="/z" className="hover:transition-transform" />',
      '<BreadcrumbLink className="transition-none">b</BreadcrumbLink>',
    ].join('\n')
    expect(anchorTimingUtilities(src).sort()).toEqual(
      [
        '<a> transition-colors',
        '<a> duration-150',
        '<a> ease-out',
        '<Link> transition',
        '<Link> delay-75',
        '<BackButton> transition-transform',
        '<BreadcrumbLink> transition-none',
      ].sort()
    )
  })

  it('keeps duration-300/500/700 on an anchor that runs an animate-* animation, nothing else', () => {
    const src = [
      '<a href="/x" className="animate-pulse duration-500 transition-colors ease-out">x</a>',
      '<Link href="/y" className="duration-500">y</Link>',
      '<a href="/z" className="animate-pulse duration-150">z</a>',
      '<a href="/w" className="animate-pulse duration-[400ms]">w</a>',
    ].join('\n')
    expect(anchorTimingUtilities(src).sort()).toEqual(
      [
        '<a> transition-colors',
        '<a> ease-out',
        '<Link> duration-500',
        '<a> duration-150',
        '<a> duration-[400ms]',
      ].sort()
    )
  })

  it('the exempt set is exactly the unlayered animation-duration classes in globals.css', () => {
    const css = stripCssComments(readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8'))
    const defined = parse(css)
      .filter((r) => r.parents.length === 0 && /^\.duration-[\w-]+$/.test(r.selector.trim()))
      .filter((r) => /animation-duration\s*:/.test(r.body))
      .map((r) => r.selector.trim().slice(1))
      .sort()
    expect(defined).toEqual(['duration-300', 'duration-500', 'duration-700'])
    for (const name of defined) expect(ANIMATION_DURATION_CLASS.test(name)).toBe(true)
    for (const name of ['duration-150', 'duration-1000', 'duration-3000', 'duration-30'])
      expect(ANIMATION_DURATION_CLASS.test(name)).toBe(false)
  })

  it('no anchor that lost a timing utility in 25.1 runs an animation', () => {
    const tags = EDITED_ANCHOR_FILES.flatMap((file) => {
      const found = anchorClassTokens(readFileSync(join(process.cwd(), file), 'utf8'))
      expect(found.length, `${file} still renders an anchor`).toBeGreaterThan(0)
      return found.map((t) => ({ file, ...t }))
    })
    const animating = tags
      .filter(({ tokens }) => tokens.some((t) => ANIMATE_UTILITY.test(t)))
      .map(({ file, name }) => `${file}: <${name}>`)
    expect(animating).toEqual([])
  })

  it('passes other elements, child-box variants and comments', () => {
    const src = [
      '<button className="transition-colors duration-150">b</button>',
      '<Button className="transition-transform">B</Button>',
      '<a href="/x" className="[&_svg]:transition-transform text-sm">x</a>',
      '<LinkPreview className="transition-opacity" />',
      '// <a className="transition-colors">',
      '<a href="/x" className="hover:text-foreground">ok</a>',
    ].join('\n')
    expect(anchorTimingUtilities(src)).toEqual([])
  })

  it('finds none in src', () => {
    const offenders = walk('src')
      .filter((file) => file.endsWith('.tsx'))
      .flatMap((file) =>
        anchorTimingUtilities(readFileSync(file, 'utf8')).map((o) => `${rel(file)}: ${o}`)
      )
    expect(offenders).toEqual([])
  })
})
