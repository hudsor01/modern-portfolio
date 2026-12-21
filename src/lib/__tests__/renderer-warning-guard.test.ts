// @vitest-environment node
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  RENDERER_WARNING,
  assertRendererGuardIntact,
  takeRendererWarnings,
} from './_shared/renderer-warning'

const ROOT = process.cwd()
const CHILD_CONFIG = 'src/lib/__tests__/_shared/renderer-warning-fixture.vitest.config.mts'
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
  'renderer-warning-replaced-real-fixture.tsx',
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

describe('renderer warning guard', () => {
  it('fails a test that raises the warning (Case 1)', async () => {
    const { child, failed } = await singleTestFailsWithGuard('renderer-warning-fixture.tsx')
    expect(failed?.title).toBe('fixture: shared context through both renderers')
    // The recorder forwards: React's own warning still reached the original console.error.
    expect(child.output).toMatch(RENDERER_WARNING)
  }, 60_000)

  it('fails the file when the warning is raised in afterAll (Case 1b)', async () => {
    const child = await failedChild('renderer-warning-afterall-fixture.tsx')
    expect(child.json?.numTotalTests).toBe(1)
    expect(child.json?.numPassedTests).toBe(1)
    const file = child.json?.testResults[0]
    expect(file?.status).toBe('failed')
    expect(file?.message).toContain(GUARD_ERROR)
    expect(child.output).toMatch(RENDERER_WARNING)
  }, 60_000)

  it('keeps the recorder on the global console, where it cannot be replaced (Case 2)', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'console')
    expect(descriptor?.configurable).toBe(false)
    expect(descriptor?.get).toBeTypeOf('function')
    expect(descriptor?.set).toBeTypeOf('function')
    expect(() => assertRendererGuardIntact()).not.toThrow()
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
      const child = await failedChild(fixture)
      const results = child.json?.testResults.flatMap((file) => file.assertionResults) ?? []
      const muting = results.filter((result) => result.title.startsWith(MUTE_PREFIX))
      const controls = results.filter((result) => result.title.startsWith('control: '))
      expect(muting.length).toBeGreaterThanOrEqual(25)
      expect(controls).toHaveLength(2)
      expect(muting.length + controls.length).toBe(results.length)
      expect(new Set(muting.map((result) => result.title)).size).toBe(muting.length)
      for (const result of controls) expect(result.status, result.title).toBe('passed')
      for (const result of muting) {
        expect(result.status, result.title).toBe('failed')
        expect(result.failureMessages.join('\n'), result.title).toContain(GUARD_ERROR)
      }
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
})

describe('the recording callable behaves like the function it wraps', () => {
  it('is identical on every read and across a spy lifecycle', () => {
    const plain = console.error
    expect(console.error).toBe(plain)
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(console.error).toBe(console.error)
      expect(console.error).not.toBe(plain)
      expect(vi.isMockFunction(console.error)).toBe(true)
      console.error('first', 1)
      expect(console.error).toHaveBeenCalledTimes(1)
      expect(vi.mocked(console.error).mock.calls).toEqual([['first', 1]])
      expect(spy).toHaveBeenCalledWith('first', 1)
    } finally {
      vi.mocked(console.error).mockRestore()
    }
    expect(vi.isMockFunction(console.error)).toBe(false)
    expect(console.error).toBe(plain)
  })

  it('records the warning below a spy whatever it does, and forwards to it', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      console.error(WARNING)
      spy.mockReturnValueOnce(undefined)
      console.error(`${WARNING} again`)
      console.error.call(console, `${WARNING} via call`)
      Reflect.apply(console.error, console, [`${WARNING} via apply`])
      expect(spy).toHaveBeenCalledTimes(4)
    } finally {
      spy.mockRestore()
    }
    // Drained here so the suite-wide afterEach does not fail this test.
    expect(takeRendererWarnings()).toHaveLength(4)
  })

  it('wraps a console assigned to the global in the same recorder', () => {
    const saved = globalThis.console
    try {
      globalThis.console = { ...saved, error: () => {} }
      console.error(WARNING)
    } finally {
      globalThis.console = saved
    }
    expect(takeRendererWarnings()).toEqual([WARNING])
  })

  it('does not throw for an argument that cannot be converted to text', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(() => console.error(Object.create(null), Symbol('s'))).not.toThrow()
    } finally {
      spy.mockRestore()
    }
    expect(takeRendererWarnings()).toEqual([])
  })
})
