// @vitest-environment node
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { RENDERER_WARNING_TEXT } from './_shared/renderer-warning'

const ROOT = process.cwd()
const CHILD_CONFIG = 'src/lib/__tests__/_shared/renderer-warning-fixture.vitest.config.mts'
const RENDERER_WARNING = new RegExp(RENDERER_WARNING_TEXT)
const GUARD_ERROR = 'React multiple-renderers warning:'
const WARNING = 'Detected multiple renderers concurrently rendering the same context provider.'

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

interface Child {
  status: number | null
  output: string
  json: ChildJson | null
}

const FIXTURES = [
  'renderer-warning-fixture.tsx',
  'renderer-warning-afterall-fixture.tsx',
  'renderer-warning-mute-jsdom-fixture.tsx',
  'renderer-warning-mute-node-fixture.ts',
  'renderer-warning-muted-real-fixture.tsx',
  'renderer-warning-real-forms-fixture.tsx',
  'renderer-warning-replaced-real-fixture.tsx',
  'renderer-warning-fnconsole-real-fixture.tsx',
  'renderer-warning-nonconfigurable-real-fixture.tsx',
  'renderer-warning-blinded-real-fixture.tsx',
  'renderer-warning-itfails-fixture.tsx',
  'renderer-warning-skipped-fixture.tsx',
  'renderer-warning-behavior-fixture.ts',
]

function runChild(fixture: string): Promise<Child> {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(VITEST|TINYPOOL)/.test(key)) delete env[key]
  }
  const jsonFile = path.join(tmpdir(), `renderer-warning-${process.pid}-${fixture}.json`)
  return new Promise((resolve, reject) => {
    const child = spawn(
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
      { cwd: ROOT, env, stdio: 'pipe' }
    )
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk
    })
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk
    })
    child.on('error', reject)
    child.on('close', (status) => {
      const json = existsSync(jsonFile)
        ? (JSON.parse(readFileSync(jsonFile, 'utf8')) as ChildJson)
        : null
      resolve({ status, output, json })
    })
  })
}

// Every fixture runs in its own Vitest process; start them together and let each test await its own.
const children = new Map<string, Promise<Child>>()
beforeAll(() => {
  for (const fixture of FIXTURES) children.set(fixture, runChild(fixture))
})

/** A fixture that must exit non-zero; returns its results. */
async function failedChild(fixture: string) {
  const child = await (children.get(fixture) as Promise<Child>)
  expect(child.status, child.output).not.toBe(0)
  expect(child.json, child.output).not.toBeNull()
  return child
}

/** The single test of a fixture must fail with the guard's message. */
async function singleTestFailsWithGuard(fixture: string) {
  const child = await failedChild(fixture)
  expect(child.json?.numTotalTests).toBe(1)
  expect(child.json?.numFailedTests).toBe(1)
  const failed = child.json?.testResults.flatMap((file) => file.assertionResults)[0]
  expect(failed?.failureMessages.join('\n')).toContain(GUARD_ERROR)
  return { child, failed }
}

/** The fixture's one test passes, yet the file must fail with the guard's message. */
async function passingTestFailingFile(fixture: string) {
  const child = await failedChild(fixture)
  expect(child.json?.numTotalTests).toBe(1)
  expect(child.json?.numPassedTests).toBe(1)
  const file = child.json?.testResults[0]
  expect(file?.status).toBe('failed')
  expect(file?.message).toContain(GUARD_ERROR)
  return child
}

/** Every `prefix` test of the fixture fails with the guard's message; its `control: ` tests pass. */
async function everyFormFails(fixture: string, prefix: string, controls: number, minimum: number) {
  const child = await failedChild(fixture)
  const results = child.json?.testResults.flatMap((file) => file.assertionResults) ?? []
  const passing = results.filter((result) => result.title.startsWith('control: '))
  const forms = results.filter((result) => result.title.startsWith(prefix))
  expect(passing).toHaveLength(controls)
  expect(forms.length).toBeGreaterThanOrEqual(minimum)
  expect(forms.length + passing.length).toBe(results.length)
  expect(new Set(forms.map((result) => result.title)).size).toBe(forms.length)
  for (const result of passing) expect(result.status, result.title).toBe('passed')
  for (const result of forms) {
    expect(result.status, result.title).toBe('failed')
    expect(result.failureMessages.join('\n'), result.title).toContain(GUARD_ERROR)
  }
}

describe('renderer warning guard', () => {
  it('fails a test that raises the warning (Case 1)', async () => {
    const { child, failed } = await singleTestFailsWithGuard('renderer-warning-fixture.tsx')
    expect(failed?.title).toBe('fixture: shared context through both renderers')
    // The recorder forwards: React's own warning still reached the original console.error.
    expect(child.output).toMatch(RENDERER_WARNING)
  }, 60_000)

  it('fails the file when the warning is raised in afterAll (Case 1b)', async () => {
    const child = await passingTestFailingFile('renderer-warning-afterall-fixture.tsx')
    expect(child.output).toMatch(RENDERER_WARNING)
  }, 60_000)

  it('keeps the recorder on the global console, where it cannot be replaced (Case 2)', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'console')
    expect(descriptor?.configurable).toBe(false)
    expect(descriptor?.get).toBeTypeOf('function')
    expect(descriptor?.set).toBeTypeOf('function')
  })

  it('exports nothing that drains or resets what was recorded', async () => {
    const recorder = await import('./_shared/renderer-warning')
    expect(Object.keys(recorder).sort()).toEqual([
      'RENDERER_WARNING_TEXT',
      'installRendererWarningRecorder',
    ])
    expect(() => recorder.installRendererWarningRecorder()).toThrow(/already installed/)
    const symbols = Object.getOwnPropertySymbols(globalThis).map(String)
    expect(symbols.filter((symbol) => /renderer-warning/.test(symbol))).toEqual([])
  })
})

describe('every way of muting console.error is still recorded (Case 3)', () => {
  const MUTE_PREFIX = 'mute: '
  const ENVIRONMENTS = [
    ['jsdom', 'renderer-warning-mute-jsdom-fixture.tsx'],
    ['node', 'renderer-warning-mute-node-fixture.ts'],
  ] as const

  it.each(ENVIRONMENTS)(
    'fails every muting form in the %s environment and passes the controls',
    async (_environment, fixture) => {
      await everyFormFails(fixture, MUTE_PREFIX, 2, 25)
    },
    60_000
  )

  it('lists the same muting forms in both environments', async () => {
    const titles = async (fixture: string) =>
      ((await failedChild(fixture)).json?.testResults ?? [])
        .flatMap((file) => file.assertionResults)
        .map((result) => result.title)
        .sort()
    expect(await titles('renderer-warning-mute-node-fixture.ts')).toEqual(
      await titles('renderer-warning-mute-jsdom-fixture.tsx')
    )
  }, 60_000)

  it("fails React's own warning raised while a spy mutes console.error", async () => {
    const { failed } = await singleTestFailsWithGuard('renderer-warning-muted-real-fixture.tsx')
    expect(failed?.title).toBe('fixture: real warning under a muting spy restored in the test')
  }, 60_000)

  it("fails React's own warning raised under a replaced global console", async () => {
    const { failed } = await singleTestFailsWithGuard('renderer-warning-replaced-real-fixture.tsx')
    expect(failed?.title).toBe('fixture: real warning under a replaced global console')
  }, 60_000)

  it.each([
    [
      'renderer-warning-fnconsole-real-fixture.tsx',
      'fixture: real warning under a function-typed global console',
    ],
    [
      'renderer-warning-nonconfigurable-real-fixture.tsx',
      'fixture: real warning under a console with a read-only error',
    ],
    [
      'renderer-warning-blinded-real-fixture.tsx',
      'fixture: real warning while built-ins are spied',
    ],
  ])(
    "fails React's own warning in %s",
    async (fixture, title) => {
      const { failed } = await singleTestFailsWithGuard(fixture)
      expect(failed?.title).toBe(title)
    },
    60_000
  )

  it('fails the test and the file when it.fails would turn the failure into a pass (Case 4)', async () => {
    const { child } = await singleTestFailsWithGuard('renderer-warning-itfails-fixture.tsx')
    expect(child.json?.testResults[0]?.message).toContain(GUARD_ERROR)
  }, 60_000)

  it('fails a file whose tests are all skipped when it warns while being collected (Case 5)', async () => {
    const child = await failedChild('renderer-warning-skipped-fixture.tsx')
    expect(child.json?.numPassedTests).toBe(0)
    expect(child.json?.testResults[0]?.status).toBe('failed')
    expect(child.json?.testResults[0]?.message).toContain(GUARD_ERROR)
  }, 60_000)

  it("fails React's own warning under every tampering of the realm and the runner (Case 6)", async () => {
    await everyFormFails('renderer-warning-real-forms-fixture.tsx', 'real: ', 1, 7)
  }, 60_000)
})

describe('the recording callable behaves like the function it wraps', () => {
  it('passes the controls and counts what the fixture raised under a spy or a replaced console', async () => {
    const child = await failedChild('renderer-warning-behavior-fixture.ts')
    const results = child.json?.testResults.flatMap((file) => file.assertionResults) ?? []
    const controls = results.filter((result) => result.title.startsWith('control: '))
    const records = results.filter((result) => result.title.startsWith('records: '))
    expect(controls).toHaveLength(3)
    expect(records).toHaveLength(2)
    for (const result of controls) expect(result.status, result.title).toBe('passed')
    // One message each: the guard's. A failed assertion inside the test would add another.
    for (const result of records) {
      expect(result.status, result.title).toBe('failed')
      expect(result.failureMessages, result.title).toHaveLength(1)
    }
    expect(records[0]?.failureMessages[0]).toContain(`${GUARD_ERROR} ${WARNING} (4 recorded)`)
    expect(records[1]?.failureMessages[0]).toContain(`${GUARD_ERROR} ${WARNING} (1 recorded)`)
  }, 60_000)
})
