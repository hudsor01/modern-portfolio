// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  RENDERER_WARNING,
  assertRendererGuardIntact,
  isRendererWarningRecorder,
  recordRendererWarning,
} from './_shared/renderer-warning'
import { stripComments } from './source-scan'

const ROOT = process.cwd()
const CHILD_CONFIG = 'src/lib/__tests__/_shared/renderer-warning-fixture.vitest.config.mts'
const GUARD_ERROR = 'React multiple-renderers warning:'

interface ChildJson {
  numTotalTests: number
  numFailedTests: number
  numPassedTests: number
  testResults: Array<{
    status: string
    message: string
    assertionResults: Array<{ title: string; status: string; failureMessages: string[] }>
  }>
}

function runChild(fixture: string) {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(VITEST|TINYPOOL)/.test(key)) delete env[key]
  }
  const jsonFile = path.join(tmpdir(), `renderer-warning-${process.pid}-${fixture}.json`)
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/vitest/vitest.mjs',
      'run',
      fixture,
      '--config',
      CHILD_CONFIG,
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${jsonFile}`,
    ],
    { cwd: ROOT, env, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }
  )
  const output = `${result.stdout}\n${result.stderr}`
  const json = existsSync(jsonFile)
    ? (JSON.parse(readFileSync(jsonFile, 'utf8')) as ChildJson)
    : null
  return { status: result.status, output, json }
}

/** Runs a fixture in a child: it must exit non-zero and report exactly one test. */
function failedChild(fixture: string) {
  const child = runChild(fixture)
  expect(child.status, child.output).not.toBe(0)
  expect(child.json, child.output).not.toBeNull()
  expect(child.json?.numTotalTests).toBe(1)
  return child
}

describe('renderer warning guard', () => {
  it('fails a test that raises the warning (Case 1)', () => {
    const { json, output } = failedChild('renderer-warning-fixture.tsx')
    expect(json?.numFailedTests).toBe(1)
    const failed = json?.testResults.flatMap((file) => file.assertionResults)[0]
    expect(failed?.title).toBe('fixture: shared context through both renderers')
    expect(failed?.failureMessages.join('\n')).toContain(GUARD_ERROR)
    // The recorder forwards: React's own warning still reached the original console.error.
    expect(output).toMatch(RENDERER_WARNING)
  }, 60_000)

  it('fails the file when the warning is raised in afterAll (Case 1b)', () => {
    const { json, output } = failedChild('renderer-warning-afterall-fixture.tsx')
    expect(json?.numPassedTests).toBe(1)
    const file = json?.testResults[0]
    expect(file?.status).toBe('failed')
    expect(file?.message).toContain(GUARD_ERROR)
    expect(output).toMatch(RENDERER_WARNING)
  }, 60_000)

  it('keeps console.error on the recorder wrapper (Case 2)', () => {
    expect(isRendererWarningRecorder(console.error)).toBe(true)
  })
})

describe('runtime probe (Case 4): any muted or replaced console.error fails, whatever the spelling', () => {
  const MUTES: Array<[string, (spy: ReturnType<typeof vi.spyOn>) => void]> = [
    ['mockImplementation(() => {})', (spy) => void spy.mockImplementation(() => {})],
    ['mockReturnValue(undefined)', (spy) => void spy.mockReturnValue(undefined)],
    ['mockImplementationOnce(() => {})', (spy) => void spy.mockImplementationOnce(() => {})],
    [
      'mockReset().mockImplementation(() => {})',
      (spy) => void spy.mockReset().mockImplementation(() => {}),
    ],
    [
      'mockImplementation(recordRendererWarning).mockReturnValue(undefined)',
      (spy) => void spy.mockImplementation(recordRendererWarning).mockReturnValue(undefined),
    ],
  ]
  it.each(MUTES)('fails while a spy has %s', (_label, mute) => {
    const spy = vi.spyOn(console, 'error')
    try {
      mute(spy)
      expect(() => assertRendererGuardIntact()).toThrow(/muted or replaced/)
    } finally {
      spy.mockRestore()
    }
  })

  it('fails while console.error is replaced outright', () => {
    const original = console.error
    try {
      console.error = () => {}
      expect(() => assertRendererGuardIntact()).toThrow(/muted or replaced/)
    } finally {
      console.error = original
    }
  })

  it('fails while the global console is replaced', () => {
    vi.stubGlobal('console', { ...console })
    try {
      expect(() => assertRendererGuardIntact()).toThrow(/console was replaced/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('passes with a bare spy and with the recorder as implementation', () => {
    const spy = vi.spyOn(console, 'error')
    try {
      expect(() => assertRendererGuardIntact()).not.toThrow()
      spy.mockImplementation(recordRendererWarning)
      expect(() => assertRendererGuardIntact()).not.toThrow()
    } finally {
      spy.mockRestore()
    }
    expect(() => assertRendererGuardIntact()).not.toThrow()
  })
})

/** The one module allowed to assign console.error: the recorder wrapper, which always forwards. */
const ASSIGNMENT_EXEMPT: Record<string, string> = {
  'src/lib/__tests__/_shared/renderer-warning.ts':
    'installRendererWarningRecorder() is the guard wrapper and always forwards to the original console.error',
}

const FIZZ_SPECIFIER = /^react-dom\/(?:server(?:\..+)?|static)$/
const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bvi\.(?:mock|doMock)\s*\(\s*)(['"])([^'"\n]+)\1/g

/**
 * The static no-mute scan is deny-by-default inside a Fizz-reaching closure (comments stripped):
 * - `console` may be used only as `console.<member>`; `console.error` only as a call, as the argument of
 *   `expect(...)`/`.toBe(...)`/`.toEqual(...)`, in a comparison or as `.mock` inspection. Any other use of the
 *   console object or of console.error as a value (alias, destructure, `console[k]`, `globalThis.console`,
 *   `vi.mocked(console)`, `as Mock`, Object.assign/defineProperty/Reflect.set, vi.stubGlobal('console')) is an offence,
 *   and so is an assignment to console.error or to a global console (the one exempt module aside).
 * - every `spyOn(console, <not a literal other than 'error'>)` must be a statement or a plain `name = ...` binding
 *   (declared, typed, assigned or a member such as this.spy); a spy inside any other expression (call argument,
 *   array, object, return, parentheses) is an offence because it cannot be followed.
 * - the chain after the spy, and every later use of its name (`name.`, `name?.`, `name!.`), may use only no-op
 *   links (mockName, mockClear, mockReset: mockReset restores the original in Vitest 5), inspection (`mock`,
 *   `mockRestore`, getMockName, getMockImplementation) and the one allowed muting call
 *   `.mockImplementation(recordRendererWarning)`. Every other member is an offence, which covers the whole
 *   muting set of the Vitest mock API (mockImplementation(Once), withImplementation, mockReturnValue(Once),
 *   mockReturnThis, mockResolvedValue(Once), mockRejectedValue(Once)) and anything added later. A name used
 *   other than as `expect(name)` or `name.member` (passed on, stored) is an offence.
 * - `console` is a token whatever precedes it (`.console` on a cast root, an alias, a call result, `['console']`);
 *   a spy target that mentions console but is not exactly console / a global root's console is an offence, and the
 *   spy callee may be anything (`vi`, an alias of vi, `vitest.vi`, `jest`, `vi?.`, a destructured `spyOn`).
 * - `recordRendererWarning` may appear only as the one argument of `.mockImplementation(...)` and in the real
 *   import from `_shared/renderer-warning`; a rebinding, shadow, alias import, wrapper or a vi.mock of that
 *   module is an offence.
 * - a spy as the expression body of a `beforeEach/afterEach/beforeAll/afterAll(() => …)` arrow is followed like a
 *   statement; in any other arrow expression body it cannot be followed and is an offence (use braces).
 * Static limits: a spy name shared with an unrelated variable of the same name is followed too (a harmless false
 * positive); a mute that is undone before the test ends is seen only by this scan, while one that survives the
 * test is also caught at runtime by assertRendererGuardIntact (setup.ts: a probe through console.error must reach
 * the recorder), whatever its spelling.
 */
const GLOBAL_ROOT = '(?:globalThis|window|global|self)'
const ERROR_MEMBER = `(?:\\.error\\b|\\[\\s*['"\`]error['"\`]\\s*\\])`
const CONSOLE_KEY = `['"\`]console['"\`]`
const SAFE_LINKS = new Set(['mockName', 'mockClear', 'mockReset'])
const INSPECT_MEMBERS = new Set(['mock', 'mockRestore', 'getMockName', 'getMockImplementation'])
const escapeRe = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Index after the string literal that opens at `i`. */
function skipString(code: string, i: number): number {
  const quote = code[i]
  let j = i + 1
  while (j < code.length) {
    if (code[j] === '\\') j += 2
    else if (code[j] === quote) return j
    else j++
  }
  return code.length - 1
}

/** Top-level arguments of the balanced `( … )` that opens at `open`, and the index after its `)`. */
function readCall(code: string, open: number): { args: string[]; end: number } | null {
  const args: string[] = []
  let depth = 0
  let argStart = open + 1
  for (let i = open; i < code.length; i++) {
    const ch = code[i] as string
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipString(code, i)
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth++
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--
      if (depth === 0) {
        args.push(code.slice(argStart, i))
        return { args: args.filter((arg, k) => k === 0 || arg.trim() !== ''), end: i + 1 }
      }
    } else if (ch === ',' && depth === 1) {
      args.push(code.slice(argStart, i))
      argStart = i + 1
    }
  }
  return null
}

/** Index of the first member of the chain at `from` that may mute the spy, or null. */
function chainOffence(code: string, from: number): number | null {
  const link = /\s*!?\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)/y
  const generics = /\s*(?:<[^()]*>)?\s*\(/y
  let i = from
  for (;;) {
    link.lastIndex = i
    const m = link.exec(code)
    if (!m) return null
    const name = m[1] as string
    const at = i + m[0].length - name.length
    let next = i + m[0].length
    let args: string[] = []
    generics.lastIndex = next
    const open = generics.exec(code)
    if (open) {
      const call = readCall(code, next + open[0].length - 1)
      if (!call) return at
      args = call.args
      next = call.end
    }
    if (INSPECT_MEMBERS.has(name)) return null
    const recorder =
      name === 'mockImplementation' &&
      args.length === 1 &&
      (args[0] ?? '').trim() === 'recordRendererWarning'
    if (!SAFE_LINKS.has(name) && !recorder) return at
    i = next
  }
}

interface MuteForm {
  label: string
  pattern: RegExp
}

/** Assignments and definitions of console / console.error; allowed only in the one exempt recorder module. */
const WRITE_FORMS: MuteForm[] = [
  {
    // whatever the object expression in front: `(globalThis as any).console.error = …`, `g.console.error = …`
    label: 'assigns console.error',
    pattern: new RegExp(
      `(?:\\bconsole\\b|${CONSOLE_KEY}\\s*\\])\\s*${ERROR_MEMBER}\\s*(?:\\?\\?|\\|\\||&&)?=(?![=>])`,
      'g'
    ),
  },
  {
    label: 'reassigns console',
    pattern: new RegExp(
      `(?:\\.\\s*console\\b|\\[\\s*${CONSOLE_KEY}\\s*\\])\\s*(?:\\?\\?|\\|\\||&&)?=(?![=>])`,
      'g'
    ),
  },
  {
    label: 'stubs the global console',
    pattern: new RegExp(`\\bstubGlobal\\s*\\(\\s*${CONSOLE_KEY}`, 'g'),
  },
  {
    label: 'defines the global console',
    pattern: new RegExp(
      `\\b(?:Object|Reflect)\\s*\\.\\s*(?:defineProperty|set|assign)\\s*\\(\\s*[^,]*\\b(?:${GLOBAL_ROOT}|console)\\b[^,]*,\\s*(?:${CONSOLE_KEY}|\\{)`,
      'g'
    ),
  },
  {
    label: 'mocks the shared renderer-warning module',
    pattern: /\b(?:mock|doMock)\s*\(\s*(['"`])[^'"`]*_shared\/renderer-warning\1/g,
  },
]

/** `console`, `globalThis.console`, `window.console`, … and `globalThis['console']`. */
const CONSOLE_TOKEN = new RegExp(`(?<![\\w$'"\`])console\\b|\\[\\s*${CONSOLE_KEY}\\s*\\]`, 'g')
const CONSOLE_TARGET = new RegExp(
  `^(?:console|${GLOBAL_ROOT}\\s*\\.\\s*console|${GLOBAL_ROOT}\\s*\\[\\s*${CONSOLE_KEY}\\s*\\])$`
)
// any callee: vi, an alias of vi, vitest.vi, jest, vi?.spyOn, a destructured spyOn, ['spyOn']
const SPY_CALL = /(?:(?<![\w$])spyOn|\[\s*['"`]spyOn['"`]\s*\])\s*(?:<[^()]*>)?\s*\(/g
const HOOK_ARROW =
  /^\s*(?:beforeEach|beforeAll|afterEach|afterAll)\s*\(\s*(?:async\s*)?\(\s*\)\s*=>\s*$/
const RECORDER_IMPORT = /\bimport\s*(?:type\s*)?\{([^}]*)\}\s*from\s*(['"])([^'"\n]+)\2/g
const SPY_BINDING =
  /^\s*(?:(?:const|let|var)\s+)?([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*(?::.*?)?=\s*(?:await\s+)?$/

/** Offences of the no-mute rules in `code`, as [label, index]. */
function muteHits(code: string, exempt: boolean): Array<[string, number]> {
  const hits: Array<[string, number]> = []
  // first argument of every spyOn(...) call: the spy rules below decide on a console target there
  const spyTargets: Array<[number, number]> = []
  for (const m of code.matchAll(SPY_CALL)) {
    const open = (m.index ?? 0) + m[0].length
    const call = readCall(code, open - 1)
    if (call) spyTargets.push([open, open + (call.args[0] ?? '').length])
  }
  if (!exempt) {
    for (const form of WRITE_FORMS) {
      for (const m of code.matchAll(form.pattern)) hits.push([form.label, m.index ?? 0])
    }
    for (const m of code.matchAll(CONSOLE_TOKEN)) {
      const index = m.index ?? 0
      const tail = code.slice(index + m[0].length)
      const before = code.slice(0, index)
      if (spyTargets.some(([from, to]) => index >= from && index < to)) continue
      const member = /^\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)/.exec(tail)
      if (member) {
        if (member[1] !== 'error') continue
        const after = tail.slice(member[0].length)
        const readOnly =
          /^\s*\(/.test(after) ||
          /^\s*(?:===?|!==?)/.test(after) ||
          /^\s*\??\.\s*mock\b/.test(after) ||
          /expect\(\s*$/.test(before) ||
          /\.(?:toBe|toEqual|toStrictEqual)\(\s*$/.test(before)
        const assignment = /^\s*(?:\?\?|\|\||&&)?=(?![=>])/.test(after) // WRITE_FORMS reports it
        if (!readOnly && !assignment) hits.push(['uses console.error as a value', index])
        continue
      }
      if (/^\s*\[\s*(['"`])(?!error\1)[\w$]+\1\s*\]/.test(tail)) continue
      hits.push(['uses console as a value', index])
    }
    // recordRendererWarning is the one allowed implementation, and only the real one: any other use,
    // rebinding, shadowing, alias import or wrapper (vi.fn(recordRendererWarning)) is an offence.
    const realImports: Array<[number, number]> = []
    for (const m of code.matchAll(RECORDER_IMPORT)) {
      if (
        /(?:^|\/)_shared\/renderer-warning$/.test(m[3] as string) &&
        !/\bas\s+recordRendererWarning\b/.test(m[1] as string)
      ) {
        realImports.push([m.index ?? 0, (m.index ?? 0) + m[0].length])
      }
    }
    for (const m of code.matchAll(/(?<![\w$])recordRendererWarning(?![\w$])/g)) {
      const index = m.index ?? 0
      if (realImports.some(([from, to]) => index >= from && index < to)) continue
      const viaSpy =
        /\bmockImplementation\s*\(\s*$/.test(code.slice(0, index)) &&
        /^\s*,?\s*\)/.test(code.slice(index + m[0].length))
      if (!viaSpy) {
        hits.push(['uses recordRendererWarning other than as a spy implementation', index])
      }
    }
  }
  const names = new Set<string>()
  for (const m of code.matchAll(SPY_CALL)) {
    const start = m.index ?? 0
    const call = readCall(code, start + m[0].length - 1)
    if (!call) continue
    const [target = '', method = ''] = call.args.map((arg) => arg.trim())
    // casts, parentheses and non-null marks are not part of what is being spied on
    const bare = target
      .replace(/\s+as\s+(?:const\b|[\w$.]+(?:<[^()]*>)?(?:\[\])*)/g, '')
      .replace(/[()!\s]/g, '')
    if (new RegExp(`^${GLOBAL_ROOT}$`).test(bare) && /^['"`]console['"`]$/.test(method)) {
      hits.push(['spies the global console', start])
      continue
    }
    if (!CONSOLE_TARGET.test(bare)) {
      // console reached through any other expression (alias, member of an alias, cast root, call result)
      if (new RegExp(`\\bconsole\\b|${CONSOLE_KEY}`).test(target)) {
        hits.push(['spies console through an expression the scan cannot follow', start])
      }
      continue
    }
    const literal = /^(['"`])([A-Za-z_$][\w$]*)\1$/.exec(method)
    if (!literal) {
      hits.push(['spies console with a method the scan cannot read', start])
      continue
    }
    if (literal[2] !== 'error') continue
    // the callee chain (vi, v, vitest.vi, jest, vi?) belongs to the spy call, not to the binding before it
    const callee = /(?:[A-Za-z_$][\w$]*\s*(?:\?\.|\.)\s*)*$/.exec(code.slice(0, start))
    const calleeStart = start - (callee?.[0].length ?? 0)
    const segStart = Math.max(
      code.lastIndexOf('\n', calleeStart - 1),
      code.lastIndexOf(';', calleeStart - 1),
      code.lastIndexOf('{', calleeStart - 1),
      code.lastIndexOf('}', calleeStart - 1)
    )
    const segment = code.slice(segStart + 1, calleeStart)
    if (segment.trim() !== '' && !HOOK_ARROW.test(segment)) {
      const bound = SPY_BINDING.exec(segment)
      if (!bound) {
        hits.push(['spies console.error inside an expression the scan cannot follow', start])
        continue
      }
      names.add((bound[1] as string).replace(/\s+/g, ''))
    }
    const bad = chainOffence(code, call.end)
    if (bad !== null) hits.push(['mutes console.error', bad])
  }
  for (const name of names) {
    const use = new RegExp(
      `(?<![\\w$.])${name.split('.').map(escapeRe).join('\\s*\\.\\s*')}(?![\\w$])`,
      'g'
    )
    for (const m of code.matchAll(use)) {
      const index = m.index ?? 0
      const end = index + m[0].length
      const before = code.slice(0, index)
      const after = code.slice(end)
      if (/\b(?:let|var|const)\s+$/.test(before)) continue
      if (/^\s*(?::.*?)?=(?![=>])\s*(?:await\s+)?(?:[\w$]+\s*(?:\?\.|\.)\s*)*spyOn\b/.test(after))
        continue
      if (/expect\(\s*$/.test(before)) continue
      if (!/^\s*!?\s*(?:\?\.|\.)/.test(after)) {
        hits.push(['passes a console.error spy on where the scan cannot follow it', index])
        continue
      }
      const bad = chainOffence(code, end)
      if (bad !== null) hits.push(['mutes console.error', bad])
    }
  }
  return hits
}

const lineOf = (src: string, index: number) => src.slice(0, index).split('\n').length

function resolveModule(from: string, specifier: string, read: (p: string) => string | undefined) {
  let base: string
  if (specifier.startsWith('@/')) base = path.posix.join('src', specifier.slice(2))
  else if (specifier.startsWith('.')) base = path.posix.join(path.posix.dirname(from), specifier)
  else return null
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
  return (
    candidates.find((candidate) => /\.[tj]sx?$/.test(candidate) && read(candidate) !== undefined) ??
    null
  )
}

/** Offences of the no-mute rules in the import closure of each Fizz-reaching root. */
function fizzMuteOffences(roots: string[], read: (p: string) => string | undefined): string[] {
  const offences = new Set<string>()
  for (const root of roots) {
    const seen = new Map<string, string>()
    let reachesFizz = false
    const queue = [root]
    while (queue.length > 0) {
      const file = queue.pop() as string
      if (seen.has(file)) continue
      const raw = read(file)
      if (raw === undefined) continue
      const code = stripComments(raw)
      seen.set(file, code)
      for (const match of code.matchAll(IMPORT_SPECIFIER)) {
        const specifier = match[2] as string
        if (FIZZ_SPECIFIER.test(specifier)) reachesFizz = true
        const next = resolveModule(file, specifier, read)
        if (next) queue.push(next)
      }
    }
    if (!reachesFizz) continue
    for (const [file, code] of seen) {
      for (const [label, index] of muteHits(code, file in ASSIGNMENT_EXEMPT)) {
        offences.add(`${file}:${lineOf(code, index)}: ${label} (reaches Fizz from ${root})`)
      }
    }
  }
  return [...offences].sort()
}

function testFilesUnder(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const rel = path.posix.join(dir, name)
    if (statSync(path.join(ROOT, rel)).isDirectory()) out.push(...testFilesUnder(rel))
    else if (/\.test\.tsx?$/.test(name)) out.push(rel)
  }
  return out
}

const readFromDisk = (p: string) => {
  const abs = path.join(ROOT, p)
  return existsSync(abs) && statSync(abs).isFile() ? readFileSync(abs, 'utf8') : undefined
}

describe('no test that reaches Fizz can mute the guard', () => {
  it('has no console.error assignment or muting spy in a Fizz-reaching closure (Case 3)', () => {
    expect(fizzMuteOffences(testFilesUnder('src'), readFromDisk)).toEqual([])
  }, 60_000)

  it('flags a second assigning module and not the exempt recorder (Case 3b)', () => {
    const fizz = ['react-dom', 'server'].join('/')
    const files: Record<string, string> = {
      'src/a/__tests__/x.test.tsx': [
        `import { renderToString } from '${fizz}'`,
        "import '@/lib/__tests__/_shared/renderer-warning'",
        "import './mute-helper'",
      ].join('\n'),
      'src/lib/__tests__/_shared/renderer-warning.ts': 'console.error = wrapper',
      'src/a/__tests__/mute-helper.ts': 'export const a = 1\nconsole.error = () => {}',
    }
    const read = (p: string) => files[p]
    const roots = ['src/a/__tests__/x.test.tsx']
    const offences = fizzMuteOffences(roots, read)
    expect(offences).toHaveLength(1)
    expect(offences[0]).toContain('src/a/__tests__/mute-helper.ts:2')
    expect(offences.join('\n')).not.toContain('renderer-warning.ts')
    files['src/a/__tests__/mute-helper.ts'] = 'export const a = 1'
    expect(fizzMuteOffences(roots, read)).toEqual([])
  })

  describe('Case 3c: every muting form is flagged, every call-through form passes', () => {
    const fizz = ['react-dom', 'server'].join('/')
    const flaggedIn = (body: string) => {
      const files: Record<string, string> = {
        'src/b/__tests__/y.test.tsx': `import { renderToString } from '${fizz}'\n${body}`,
      }
      return fizzMuteOffences(['src/b/__tests__/y.test.tsx'], (p) => files[p])
    }
    const MUTING_FORMS: Array<[string, string]> = [
      ['inline mockImplementation', "vi.spyOn(console, 'error').mockImplementation(() => {})"],
      [
        'inline mockImplementationOnce',
        "vi.spyOn(console, 'error').mockImplementationOnce(() => {})",
      ],
      ['inline mockReturnValue', "vi.spyOn(console, 'error').mockReturnValue(undefined)"],
      ['inline mockReturnValueOnce', "vi.spyOn(console, 'error').mockReturnValueOnce(undefined)"],
      ['inline mockReturnThis', "vi.spyOn(console, 'error').mockReturnThis()"],
      ['inline mockResolvedValue', "vi.spyOn(console, 'error').mockResolvedValue(undefined)"],
      [
        'inline mockRejectedValueOnce',
        "vi.spyOn(console, 'error').mockRejectedValueOnce(new Error('x'))",
      ],
      [
        'inline withImplementation',
        "vi.spyOn(console, 'error').withImplementation(() => {}, () => {})",
      ],
      [
        'neutral link before the mute',
        "vi.spyOn(console, 'error').mockName('q').mockImplementation(() => {})",
      ],
      ['wrong implementation argument', "vi.spyOn(console, 'error').mockImplementation(noop)"],
      [
        'double-quoted key on its own line',
        'vi.spyOn(console, "error")\n  .mockImplementation(() => {})',
      ],
      ['declared spy', "const spy = vi.spyOn(console, 'error')\nspy.mockImplementation(() => {})"],
      [
        'typed spy',
        "const spy: MockInstance = vi.spyOn(console, 'error')\nspy.mockReturnValue(undefined)",
      ],
      [
        'spy assigned without a declaration',
        "let spy\nspy = vi.spyOn(console, 'error')\nspy.mockImplementation(() => {})",
      ],
      [
        'spy kept on a member',
        "this.spy = vi.spyOn(console, 'error')\nthis.spy.mockImplementation(() => {})",
      ],
      [
        'spy on globalThis.console',
        "vi.spyOn(globalThis.console, 'error').mockImplementation(() => {})",
      ],
      ['spy on window.console', "vi.spyOn(window.console, 'error').mockImplementation(() => {})"],
      [
        'spy on an alias of console',
        "const c = console\nvi.spyOn(c, 'error').mockImplementation(() => {})",
      ],
      ['vi.mocked(console.error)', 'vi.mocked(console.error).mockImplementation(() => {})'],
      ['cast console.error', '(console.error as Mock).mockReturnValue(undefined)'],
      ['console.error assignment', 'console.error = () => {}'],
      ['console.error compound assignment', 'console.error ??= () => {}'],
      ["console['error'] assignment", "console['error'] = () => {}"],
      ['globalThis.console.error assignment', 'globalThis.console.error = vi.fn()'],
      ['window.console.error assignment', 'window.console.error = vi.fn()'],
      ['globalThis.console replaced', 'globalThis.console = { ...console, error: noop }'],
      ['vi.stubGlobal console', "vi.stubGlobal('console', { error: noop })"],
      [
        'Object.defineProperty on console',
        "Object.defineProperty(console, 'error', { value: noop })",
      ],
      [
        'Object.defineProperties on console',
        'Object.defineProperties(console, { error: { value: noop } })',
      ],
      ['Object.assign onto console', 'Object.assign(console, { error: noop })'],
      ['Reflect.set on console', "Reflect.set(console, 'error', noop)"],
      [
        'Object.defineProperty on globalThis console',
        "Object.defineProperty(globalThis, 'console', { value: {} })",
      ],
      // forms found by review: non-literal keys, typed arrow annotations, optional chaining, reset chains, casts
      [
        'loop over console methods',
        "for (const m of ['warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})",
      ],
      [
        'method name held in a variable',
        "const method = 'error'\nvi.spyOn(console, method).mockImplementation(() => {})",
      ],
      ['computed console key assignment', 'console[k] = vi.fn()'],
      [
        'typed spy whose annotation holds an arrow',
        "const spy: MockInstance<(...a: unknown[]) => void> = vi.spyOn(console, 'error')\nspy.mockImplementation(() => {})",
      ],
      [
        'optional chaining on the spy',
        "const spy = vi.spyOn(console, 'error')\nspy?.mockImplementation(() => {})",
      ],
      [
        'non-null assertion on the spy',
        "const spy = vi.spyOn(console, 'error')\nspy!.mockImplementation(() => {})",
      ],
      [
        'mock reset then mute',
        "const spy = vi.spyOn(console, 'error')\nspy.mockReset().mockImplementation(() => {})",
      ],
      [
        'inline reset then mute',
        "vi.spyOn(console, 'error').mockReset().mockReturnValue(undefined)",
      ],
      [
        'a mute chained after the allowed recorder call',
        "vi.spyOn(console, 'error').mockImplementation(recordRendererWarning).mockReturnValue(undefined)",
      ],
      [
        'console cast before spying',
        "vi.spyOn(console as any, 'error').mockImplementation(() => {})",
      ],
      [
        'spyOn with type arguments',
        "vi.spyOn<Console, 'error'>(console, 'error').mockImplementation(() => {})",
      ],
      [
        'spy stored in an object',
        "const mocks = { error: vi.spyOn(console, 'error') }\nmocks.error.mockImplementation(() => {})",
      ],
      [
        'parenthesised spy',
        "const spy = (vi.spyOn(console, 'error'))\nspy.mockImplementation(() => {})",
      ],
      [
        'spy returned from a helper',
        "const make = () => vi.spyOn(console, 'error')\nmake().mockImplementation(() => {})",
      ],
      [
        'spy kept in an array',
        "const [spy] = [vi.spyOn(console, 'error')]\nspy.mockImplementation(() => {})",
      ],
      ['spy handed to another function', "const spy = vi.spyOn(console, 'error')\nsilence(spy)"],
      [
        'neutral link with a nested call',
        "vi.spyOn(console, 'error').mockName(String(1)).mockImplementation(() => {})",
      ],
      ['vi.mocked(console)', 'vi.mocked(console).error.mockImplementation(() => {})'],
      [
        'cast with generics',
        '(console.error as Mock<(...a: unknown[]) => void>).mockImplementation(() => {})',
      ],
      ['Object.assign onto globalThis', 'Object.assign(globalThis, { console: makeConsole() })'],
      ["globalThis['console'] member assignment", "globalThis['console'].error = noop"],
      ['destructured console', 'const { console: c } = globalThis\nc.error = noop'],
      [
        'spyOn taken out of vi',
        "const { spyOn } = vi\nspyOn(console, 'error').mockImplementation(() => {})",
      ],
      [
        'spy on the global console property',
        "vi.spyOn(globalThis, 'console', 'get').mockReturnValue(fake)",
      ],
      ['console.error handed on as a value', 'silence(console.error)'],
      ['console as an argument', 'patch(console)'],
      // forms found by the second review: cast roots, aliased vi, shadowed recorder, nested roots
      ['cast global assignment', '(globalThis as any).console.error = () => {}'],
      ['cast window assignment', '(window as any).console.error = vi.fn()'],
      ['cast global console replaced', '(globalThis as any).console = { ...console }'],
      [
        'cast global console held in a variable',
        'const target = (globalThis as any).console\ntarget.error = () => {}',
      ],
      [
        'spy on a cast root',
        "vi.spyOn((globalThis as any).console, 'error').mockImplementation(() => {})",
      ],
      [
        'aliased vi',
        "import { vi as v } from 'vitest'\nv.spyOn(console, 'error').mockImplementation(() => {})",
      ],
      ['vitest.vi callee', "vitest.vi.spyOn(console, 'error').mockImplementation(() => {})"],
      ['jest callee', "jest.spyOn(console, 'error').mockImplementation(() => {})"],
      ['optional-chained vi', "vi?.spyOn(console, 'error').mockImplementation(() => {})"],
      ['bracket spyOn', "vi['spyOn'](console, 'error').mockImplementation(() => {})"],
      [
        'aliased vi bound spy',
        "const spy = v.spyOn(console, 'error')\nspy.mockReturnValue(undefined)",
      ],
      ['nested global root assignment', 'globalThis.window.console.error = () => {}'],
      ['aliased global root assignment', 'const g = globalThis\ng.console.error = () => {}'],
      [
        'spy on a member of an aliased root',
        "const g = globalThis\nvi.spyOn(g.console, 'error').mockImplementation(() => {})",
      ],
      [
        'locally shadowed recorder',
        "const recordRendererWarning = () => {}\nvi.spyOn(console, 'error').mockImplementation(recordRendererWarning)",
      ],
      [
        'recorder imported from elsewhere',
        "import { recordRendererWarning } from './fake'\nvi.spyOn(console, 'error').mockImplementation(recordRendererWarning)",
      ],
      [
        'recorder import renamed',
        "import { noop as recordRendererWarning } from './_shared/renderer-warning'\nvi.spyOn(console, 'error').mockImplementation(recordRendererWarning)",
      ],
      [
        'recorder wrapped',
        "vi.spyOn(console, 'error').mockImplementation(vi.fn(recordRendererWarning))",
      ],
      [
        'renderer-warning module mocked',
        "vi.mock('./_shared/renderer-warning', () => ({ recordRendererWarning: () => {} }))",
      ],
      [
        'muting spy as a non-hook arrow body',
        "const make = () => vi.spyOn(console, 'error').mockImplementation(recordRendererWarning)",
      ],
      [
        'muting spy as a hook arrow body',
        "beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))",
      ],
    ]
    it.each(MUTING_FORMS)('flags %s', (_label, body) => {
      const offences = flaggedIn(body)
      expect(offences.length).toBeGreaterThan(0)
      expect(offences.join('\n')).toContain('src/b/__tests__/y.test.tsx:')
    })

    const CALL_THROUGH_FORMS: Array<[string, string]> = [
      [
        'recorder mockImplementation',
        "vi.spyOn(console, 'error').mockImplementation(recordRendererWarning)",
      ],
      [
        'bound recorder mockImplementation',
        "const spy = vi.spyOn(console, 'error')\nspy.mockImplementation(recordRendererWarning)",
      ],
      ['bare spy', "const spy = vi.spyOn(console, 'error')\nexpect(spy).toHaveBeenCalled()"],
      [
        'spy resets',
        "const spy = vi.spyOn(console, 'error')\nspy.mockClear()\nspy.mockReset()\nspy.mockRestore()",
      ],
      [
        'a muting call on another spy',
        "const log = vi.spyOn(console, 'log')\nlog.mockImplementation(() => {})",
      ],
      [
        'reading console.error',
        'expect(console.error).toBe(console.error)\nconst e = console.error === noop',
      ],
      [
        'typed bound recorder spy inspected through expect and mock',
        "const spy: MockInstance<(...a: unknown[]) => void> = vi.spyOn(console, 'error')\nspy?.mockImplementation(recordRendererWarning)\nexpect(spy).toHaveBeenCalled()\nexpect(spy.mock.calls).toHaveLength(1)\nspy!.mockClear().mockName('q')",
      ],
      [
        'recorder call with a trailing comma and a spy on a member',
        "this.spy = vi.spyOn(console, 'error').mockName('e')\nthis.spy.mockImplementation(recordRendererWarning,)\nthis.spy.mockRestore()",
      ],
      [
        'console.log and console.warn used freely',
        "console.log = noop\nconsole.warn('x')\nconst w = console.warn",
      ],
      ['calling console.error', "console.error('boom')"],
      [
        'the real recorder import',
        "import { recordRendererWarning } from './_shared/renderer-warning'\nvi.spyOn(console, 'error').mockImplementation(recordRendererWarning)",
      ],
      [
        'aliased vi with the recorder',
        "const spy = v.spyOn(console, 'error')\nspy.mockImplementation(recordRendererWarning)",
      ],
      [
        'recorder spy as a hook arrow body',
        "beforeEach(() => vi.spyOn(console, 'error').mockImplementation(recordRendererWarning))",
      ],
      [
        'recorder spy in a braces hook body',
        "beforeEach(() => {\n  vi.spyOn(console, 'error').mockImplementation(recordRendererWarning)\n})",
      ],
      [
        'cast global root read',
        "const w = (globalThis as any).console.warn\n(globalThis as any).console.log('x')",
      ],
      [
        'spy on a cast console.log',
        "vi.spyOn((globalThis as any).console, 'log').mockImplementation(() => {})",
      ],
      ['unrelated assignment', 'const logger = { error: noop }\nlogger.error = noop'],
    ]
    it.each(CALL_THROUGH_FORMS)('passes %s', (_label, body) => {
      expect(flaggedIn(body)).toEqual([])
    })

    it('reports the offending line number of a multi-line spy', () => {
      expect(
        flaggedIn(
          "const x = 1\nconst spy = vi.spyOn(console, 'error')\nspy.mockImplementation(noop)"
        )[0]
      ).toContain('y.test.tsx:4')
    })
  })
})
