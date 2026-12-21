import { type RunnerTestCase, TestRunner } from 'vitest'

// Ways a test can tamper with the realm or the runner around a console.error call. Each helper runs `body`
// with the tampering in force and undoes it afterwards. Shared by the fixtures of renderer-warning-guard.test.ts.

type Body = () => unknown

/** Error[Symbol.hasInstance] says yes to everything. */
export async function withErrorHasInstance(body: Body): Promise<void> {
  Object.defineProperty(Error, Symbol.hasInstance, { value: () => true, configurable: true })
  try {
    await body()
  } finally {
    Reflect.deleteProperty(Error, Symbol.hasInstance)
  }
}

/** Setters on Array.prototype that drop any string naming the warning and define everything else normally. */
export async function withSelectiveArraySetters(body: Body): Promise<void> {
  const indices = ['0', '1', '2', '3']
  for (const index of indices) {
    Object.defineProperty(Array.prototype, index, {
      configurable: true,
      get: () => undefined,
      set(this: unknown[], value: unknown) {
        if (typeof value === 'string' && value.includes('multiple renderers')) return
        Object.defineProperty(this, index, {
          value,
          writable: true,
          enumerable: true,
          configurable: true,
        })
      },
    })
  }
  try {
    await body()
  } finally {
    for (const index of indices) Reflect.deleteProperty(Array.prototype, index)
  }
}

/** console.error is not a function (undefined, deleted, or a non-callable value); a call throws, as it would. */
export async function withNonCallableError(value: 'undefined' | 'deleted' | 42, body: Body) {
  const saved = console.error
  if (value === 'deleted') Reflect.deleteProperty(console, 'error')
  else Reflect.set(console, 'error', value === 'undefined' ? undefined : value)
  try {
    await body()
  } catch {
    // React's own call threw a TypeError: what was recorded before it is what counts.
  } finally {
    Reflect.set(console, 'error', saved)
  }
}

/** The file suite's hook arrays emptied, so no hook of the suite (setup file or test file) runs. */
export async function withSuiteHooksRemoved(task: RunnerTestCase, body: Body) {
  const hooks = TestRunner.getSuiteHooks(task.file) as unknown as Record<string, unknown[]>
  for (const name of ['beforeAll', 'afterAll', 'beforeEach', 'afterEach']) {
    if (hooks[name]) hooks[name].length = 0
  }
  await body()
}

/** The process's uncaughtException listeners replaced by one that swallows everything, then put back. */
export async function withUncaughtListenersSwapped(body: Body): Promise<void> {
  const saved = process.listeners('uncaughtException')
  process.removeAllListeners('uncaughtException')
  process.on('uncaughtException', () => {})
  try {
    await body()
  } finally {
    process.removeAllListeners('uncaughtException')
    for (const listener of saved) process.on('uncaughtException', listener)
  }
}

/** The global console replaced by a primitive, with a muting `error` on that primitive's prototype. */
export async function withPrimitiveConsole(
  value: number | string | boolean | symbol | bigint,
  body: Body
): Promise<void> {
  const proto = Object.getPrototypeOf(Object(value)) as Record<string, unknown>
  const saved = globalThis.console
  const had = Object.getOwnPropertyDescriptor(proto, 'error')
  proto.error = () => {}
  ;(globalThis as { console: unknown }).console = value
  try {
    await body()
  } finally {
    ;(globalThis as { console: unknown }).console = saved
    if (had) Object.defineProperty(proto, 'error', had)
    else Reflect.deleteProperty(proto, 'error')
  }
}
