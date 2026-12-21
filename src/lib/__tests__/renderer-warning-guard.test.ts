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
const CONSOLE_ASSIGNMENT = /\bconsole\.error\s*=(?!=)/g
const MUTING_METHOD =
  '(?:mockImplementationOnce|mockImplementation|mockReturnValueOnce|mockReturnValue)'
const SPY_CHAIN = new RegExp(
  `spyOn\\(\\s*console\\s*,\\s*['"]error['"]\\s*\\)\\s*\\.${MUTING_METHOD}\\s*\\(\\s*([^)]*)\\)`,
  'g'
)
const SPY_BINDING =
  /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*vi\.spyOn\(\s*console\s*,\s*['"]error['"]\s*\)/g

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
      if (!(file in ASSIGNMENT_EXEMPT)) {
        for (const m of code.matchAll(CONSOLE_ASSIGNMENT)) {
          offences.add(
            `${file}:${lineOf(code, m.index ?? 0)}: assigns console.error (reaches Fizz from ${root})`
          )
        }
      }
      const muting = [
        ...code.matchAll(SPY_CHAIN),
        ...[...code.matchAll(SPY_BINDING)].flatMap((binding) => [
          ...code.matchAll(
            new RegExp(`\\b${binding[1]}\\.${MUTING_METHOD}\\s*\\(\\s*([^)]*)\\)`, 'g')
          ),
        ]),
      ]
      for (const m of muting) {
        if ((m[1] ?? '').trim() === 'recordRendererWarning' && /mockImplementation\s*\(/.test(m[0]))
          continue
        offences.add(
          `${file}:${lineOf(code, m.index ?? 0)}: mutes console.error (reaches Fizz from ${root})`
        )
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
})
