// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { RENDERER_WARNING, isRendererWarningRecorder } from './_shared/renderer-warning'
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

/** The one module allowed to assign console.error: the recorder wrapper, which always forwards. */
const ASSIGNMENT_EXEMPT: Record<string, string> = {
  'src/lib/__tests__/_shared/renderer-warning.ts':
    'installRendererWarningRecorder() is the guard wrapper and always forwards to the original console.error',
}

const FIZZ_SPECIFIER = /^react-dom\/(?:server(?:\..+)?|static)$/
const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bvi\.(?:mock|doMock)\s*\(\s*)(['"])([^'"\n]+)\1/g

/**
 * What counts as muting console.error, decided from Vitest's mock API (vi.spyOn returns a MockInstance):
 * - replacing the implementation: mockImplementation, mockImplementationOnce, withImplementation (temporary);
 * - replacing the result: mockReturnValue(Once), mockReturnThis, mockResolvedValue(Once), mockRejectedValue(Once).
 * mockClear, mockReset, mockRestore, mockName and the mock.* inspectors never mute (in Vitest 5 mockReset
 * on a spy restores the original implementation), and a bare vi.spyOn(console, 'error') calls through.
 * The only allowed muting call is `.mockImplementation(recordRendererWarning)`, which records and forwards nothing
 * else but keeps the guard alive. Writers that replace console or console.error wholesale (assignment, compound
 * assignment, defineProperty/defineProperties, Object.assign, Reflect.set/defineProperty, vi.stubGlobal('console'),
 * globalThis.console = ...) are offences everywhere except the one exempt recorder module.
 * Static limits: a spy handed through a function return or an object the scan cannot name is not followed
 * (the runtime guard in setup.ts still records every renderer warning that reaches console.error).
 */
const MUTING_METHOD =
  '(?:mockImplementationOnce|mockImplementation|withImplementation|mockReturnValueOnce|mockReturnValue|mockReturnThis|mockResolvedValueOnce|mockResolvedValue|mockRejectedValueOnce|mockRejectedValue)'
const GLOBAL_ROOT = '(?:globalThis|window|global|self)'
const ERROR_MEMBER = `(?:\\.error\\b|\\[\\s*['"\`]error['"\`]\\s*\\])`
const NEUTRAL_LINKS = '(?:\\s*\\.\\s*mock(?:Name|Clear)\\s*\\([^)]*\\))*'
const escapeRe = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Names that stand for the console object in `src`: console, globalThis.console, window.console, … and aliases. */
function consoleRef(code: string): string {
  const aliases = [
    ...code.matchAll(
      new RegExp(
        `(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*(?::[^=\\n]+)?=\\s*(?:${GLOBAL_ROOT}\\s*\\.\\s*)?console\\s*(?:;|\\n|$)`,
        'g'
      )
    ),
  ].map((m) => escapeRe(m[1] as string))
  return `(?<![\\w$.])(?:(?:${GLOBAL_ROOT}\\s*\\.\\s*)?console${aliases.map((a) => `|${a}`).join('')})`
}

interface MuteForm {
  label: string
  /** writers are allowed in the one exempt recorder module; every other form never is */
  writer: boolean
  pattern: (c: string) => RegExp
  /** true when the match is the single allowed muting call */
  allowed?: (match: RegExpMatchArray) => boolean
}

const isRecorderCall = (m: RegExpMatchArray) =>
  /mockImplementation\s*\(\s*recordRendererWarning\s*,?\s*\)/.test(m[0])

const WRITE_FORMS: MuteForm[] = [
  {
    label: 'assigns console.error',
    writer: true,
    pattern: (c) => new RegExp(`${c}\\s*${ERROR_MEMBER}\\s*(?:\\?\\?|\\|\\||&&)?=(?![=>])`, 'g'),
  },
  {
    label: 'reassigns console',
    writer: true,
    pattern: () =>
      new RegExp(
        `(?<![\\w$.])${GLOBAL_ROOT}\\s*\\.\\s*console\\s*(?:\\?\\?|\\|\\||&&)?=(?![=>])`,
        'g'
      ),
  },
  {
    label: 'defines console.error',
    writer: true,
    pattern: (c) =>
      new RegExp(
        `(?:Object|Reflect)\\s*\\.\\s*(?:defineProperty|defineProperties|set|assign|setPrototypeOf)\\s*\\(\\s*${c}\\s*[,)]`,
        'g'
      ),
  },
  {
    label: 'defines the global console',
    writer: true,
    pattern: () =>
      new RegExp(
        `(?:Object|Reflect)\\s*\\.\\s*(?:defineProperty|set)\\s*\\(\\s*${GLOBAL_ROOT}\\s*,\\s*['"\`]console['"\`]`,
        'g'
      ),
  },
  {
    label: 'stubs the global console',
    writer: true,
    pattern: () => /\bvi\s*\.\s*stubGlobal\s*\(\s*['"`]console['"`]/g,
  },
]

/** Offences of the no-mute rules in `code`, as [label, index]. `binding` spies are followed by name. */
function muteHits(code: string, exempt: boolean): Array<[string, number]> {
  const c = consoleRef(code)
  const hits: Array<[string, number]> = []
  for (const form of WRITE_FORMS) {
    if (form.writer && exempt) continue
    for (const m of code.matchAll(form.pattern(c))) hits.push([form.label, m.index ?? 0])
  }
  const spy = `\\bvi\\s*\\.\\s*spyOn\\s*\\(\\s*${c}\\s*,\\s*['"\`]error['"\`]\\s*(?:as\\s+[\\w$.]+\\s*)?\\)`
  const muteCall = (target: string) =>
    new RegExp(`${target}${NEUTRAL_LINKS}\\s*\\.\\s*${MUTING_METHOD}\\s*\\(\\s*([^)]*)\\)`, 'g')
  const chains: Array<[string, RegExp]> = [
    ['mutes console.error', muteCall(spy)],
    [
      'mutes console.error',
      muteCall(
        `(?:\\bvi\\s*\\.\\s*mocked\\s*\\(\\s*|\\(\\s*)${c}\\s*${ERROR_MEMBER}(?:\\s+as\\s+[^)\\n]+?)?\\s*\\)`
      ),
    ],
  ]
  // spies bound to a name: declaration (const/let/var, typed or not), bare or member assignment (spy = ..., this.spy = ...)
  const bound = new RegExp(
    `((?<![\\w$.])[A-Za-z_$][\\w$]*(?:\\s*\\.\\s*[A-Za-z_$][\\w$]*)*)\\s*(?::[^=\\n]+)?=(?![=>])\\s*(?:await\\s+)?${spy}`,
    'g'
  )
  const names = new Set([...code.matchAll(bound)].map((m) => (m[1] as string).replace(/\s+/g, '')))
  for (const name of names) {
    chains.push([
      'mutes console.error',
      muteCall(`(?<![\\w$.])${name.split('.').map(escapeRe).join('\\s*\\.\\s*')}`),
    ])
  }
  for (const [label, re] of chains) {
    for (const m of code.matchAll(re)) {
      if (isRecorderCall(m)) continue
      hits.push([label, m.index ?? 0])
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
