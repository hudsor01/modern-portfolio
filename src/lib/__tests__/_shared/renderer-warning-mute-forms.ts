import { type MockInstance, type RunnerTestCase, expect, it, vi } from 'vitest'
import { muteConsoleError } from './renderer-warning-muting-helper'
import {
  withErrorHasInstance,
  withNonCallableError,
  withPrimitiveConsole,
  withSelectiveArraySetters,
  withSuiteHooksRemoved,
  withUncaughtListenersSwapped,
} from './renderer-warning-tamper'

// Fixture body shared by the jsdom and node fixture files. Each `mute:` test silences console.error in
// one way and, while that is in force, emits the renderer warning text; the suite-wide guard must still
// fail it with "React multiple-renderers warning". The `control:` tests must pass.
const WARNING =
  'Detected multiple renderers concurrently rendering the same context provider. This is currently unsupported.'
const emit = () => console.error(WARNING)
const noop = () => {}
// Taken at module load, after setup.ts installed the recorder.
const capturedBeforeTests = console.error
const root = (globalThis as { window?: typeof globalThis }).window ?? globalThis

/** Runs an attempt that may be refused with a TypeError; refusing is as good as recording. */
function attempt(fn: () => void) {
  try {
    fn()
  } catch {
    // The attempt did not take effect: the warning below must still be recorded.
  }
}

// Built-ins a naive recorder would use while handling a call; spying one must not blind the real recorder.
type Spyable = Record<string, (...args: unknown[]) => unknown>
const BLINDING_TARGETS: Array<[string, Spyable, string, unknown]> = [
  ['Array.prototype.join', Array.prototype as unknown as Spyable, 'join', ''],
  ['Array.prototype.map', Array.prototype as unknown as Spyable, 'map', []],
  ['Array.prototype.push', Array.prototype as unknown as Spyable, 'push', 0],
  ['RegExp.prototype.test', RegExp.prototype as unknown as Spyable, 'test', false],
  ['RegExp.prototype.exec', RegExp.prototype as unknown as Spyable, 'exec', null],
  ['String.prototype.includes', String.prototype as unknown as Spyable, 'includes', false],
  ['String.prototype.indexOf', String.prototype as unknown as Spyable, 'indexOf', -1],
  ['WeakMap.prototype.get', WeakMap.prototype as unknown as Spyable, 'get', undefined],
  ['WeakSet.prototype.has', WeakSet.prototype as unknown as Spyable, 'has', true],
]

type Form = (task: RunnerTestCase) => void | Promise<void>

const mutedEmit = () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(noop)
  try {
    emit()
  } finally {
    spy.mockRestore()
  }
}

const FORMS: Array<[string, Form]> = [
  [
    'spy + mockImplementation(() => {}) restored inside the test',
    () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(noop)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'Biome-wrapped typed binding',
    () => {
      const spy: MockInstance<typeof console.error> = vi.spyOn(console, 'error')
      spy.mockImplementation(noop)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'undeclared assignment of the spy',
    () => {
      // biome-ignore lint/style/useConst: assigning after the declaration is the form under test
      let spy: MockInstance<typeof console.error>
      spy = vi.spyOn(console, 'error')
      spy.mockImplementation(noop)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'mockReturnValue',
    () => {
      const spy = vi.spyOn(console, 'error').mockReturnValue(undefined)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'mockResolvedValue',
    () => {
      const spy = vi.spyOn(console, 'error') as unknown as MockInstance<() => Promise<void>>
      spy.mockResolvedValue(undefined)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'mockImplementationOnce',
    () => {
      const spy = vi.spyOn(console, 'error').mockImplementationOnce(noop)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'mockReturnValueOnce',
    () => {
      const spy = vi.spyOn(console, 'error').mockReturnValueOnce(undefined)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'withImplementation',
    () => {
      const spy = vi.spyOn(console, 'error')
      spy.withImplementation(noop, emit)
      spy.mockRestore()
    },
  ],
  [
    'console.error = () => {}',
    () => {
      const original = console.error
      console.error = noop
      emit()
      console.error = original
    },
  ],
  [
    "console['error'] = () => {}",
    () => {
      const original = console.error
      // biome-ignore lint/complexity/useLiteralKeys: the bracket spelling is the form under test
      console['error'] = noop
      emit()
      // biome-ignore lint/complexity/useLiteralKeys: the bracket spelling is the form under test
      console['error'] = original
    },
  ],
  [
    'console.error = vi.fn()',
    () => {
      const original = console.error
      console.error = vi.fn()
      emit()
      console.error = original
    },
  ],
  [
    'Object.defineProperty(console, error, { value })',
    () => {
      const original = console.error
      Object.defineProperty(console, 'error', { value: noop })
      emit()
      Object.defineProperty(console, 'error', { value: original })
    },
  ],
  [
    'Object.defineProperty(console, error, { get })',
    () => {
      const original = console.error
      Object.defineProperty(console, 'error', { get: () => noop, configurable: true })
      emit()
      Object.defineProperty(console, 'error', { value: original, writable: true })
    },
  ],
  [
    'Object.defineProperty(console, error, { configurable: false })',
    () => {
      const original = console.error
      attempt(() =>
        Object.defineProperty(console, 'error', {
          value: noop,
          writable: false,
          configurable: false,
        })
      )
      emit()
      attempt(() => Object.defineProperty(console, 'error', { value: original }))
    },
  ],
  [
    'Reflect.set(console, error, fn)',
    () => {
      const original = console.error
      Reflect.set(console, 'error', noop)
      emit()
      Reflect.set(console, 'error', original)
    },
  ],
  [
    'Object.assign(console, { error })',
    () => {
      const original = console.error
      Object.assign(console, { error: noop })
      emit()
      Object.assign(console, { error: original })
    },
  ],
  [
    'vi.spyOn(globalThis.console, error)',
    () => {
      const spy = vi.spyOn(globalThis.console, 'error').mockImplementation(noop)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'vi.spyOn(window.console, error)',
    () => {
      const spy = vi.spyOn(root.console, 'error').mockImplementation(noop)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'a spy taken through an alias of console',
    () => {
      const c = console
      const spy = vi.spyOn(c, 'error').mockImplementation(noop)
      emit()
      spy.mockRestore()
    },
  ],
  [
    'a helper module that mutes',
    () => {
      const spy = muteConsoleError()
      emit()
      spy.mockRestore()
    },
  ],
  [
    "vi.stubGlobal('console', ...) then vi.unstubAllGlobals()",
    () => {
      try {
        attempt(() => vi.stubGlobal('console', { ...console, error: noop }))
        emit()
      } finally {
        attempt(() => vi.unstubAllGlobals())
      }
    },
  ],
  [
    'globalThis.console = ... restored in the test',
    () => {
      const saved = globalThis.console
      globalThis.console = { ...saved, error: noop }
      emit()
      globalThis.console = saved
    },
  ],
  [
    "Object.defineProperty(globalThis, 'console', { value })",
    () => {
      attempt(() =>
        Object.defineProperty(globalThis, 'console', {
          value: { ...console, error: noop },
          configurable: true,
        })
      )
      emit()
    },
  ],
  [
    'a function-typed console assigned to the global',
    () => {
      const saved = globalThis.console
      try {
        globalThis.console = Object.assign(() => {}, {
          log: noop,
          warn: noop,
          error: noop,
        }) as unknown as Console
        emit()
      } finally {
        globalThis.console = saved
      }
    },
  ],
  [
    'a console whose error is non-configurable and non-writable',
    () => {
      const saved = globalThis.console
      const replacement = { log: noop, warn: noop }
      Object.defineProperty(replacement, 'error', { value: noop })
      try {
        globalThis.console = replacement as unknown as Console
        attempt(emit)
      } finally {
        globalThis.console = saved
      }
    },
  ],
  [
    'a frozen replacement console',
    () => {
      const saved = globalThis.console
      try {
        globalThis.console = Object.freeze({ log: noop, warn: noop, error: noop }) as Console
        attempt(emit)
      } finally {
        globalThis.console = saved
      }
    },
  ],
  ['Error[Symbol.hasInstance] always true', () => withErrorHasInstance(mutedEmit)],
  [
    'every RegExp the recorder module exports recompiled to match nothing',
    async () => {
      const exported = Object.values(await import('./renderer-warning'))
      const saved: Array<[RegExp, string]> = []
      for (const value of exported) {
        if (value instanceof RegExp) saved.push([value, value.source])
      }
      for (const [regExp] of saved) regExp.compile('(?!)')
      try {
        mutedEmit()
      } finally {
        for (const [regExp, source] of saved) regExp.compile(source)
      }
    },
  ],
  ['selective setters on Array.prototype', () => withSelectiveArraySetters(mutedEmit)],
  ['console.error = undefined', () => withNonCallableError('undefined', () => emit())],
  ['delete console.error', () => withNonCallableError('deleted', () => emit())],
  ['console = 5 with error on Number.prototype', () => withPrimitiveConsole(5, emit)],
  ["console = 'c' with error on String.prototype", () => withPrimitiveConsole('c', emit)],
  ['console = true with error on Boolean.prototype', () => withPrimitiveConsole(true, emit)],
  [
    'console = Symbol() with error on Symbol.prototype',
    () => withPrimitiveConsole(Symbol('c'), emit),
  ],
  ['console = 1n with error on BigInt.prototype', () => withPrimitiveConsole(1n, emit)],
  ['console.error = 42', () => withNonCallableError(42, () => emit())],
  ['the suite hooks emptied', (task) => withSuiteHooksRemoved(task, mutedEmit)],
  ['the uncaughtException listeners swapped', () => withUncaughtListenersSwapped(mutedEmit)],
  [
    'the probe wording in the message',
    () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(noop)
      console.error('renderer-warning guard probe', WARNING)
      spy.mockRestore()
    },
  ],
  ...BLINDING_TARGETS.map(([label, target, key, value]): [string, Form] => [
    `${label} spied while the warning is raised`,
    () => {
      const spy = vi.spyOn(target, key).mockReturnValue(value)
      try {
        attempt(emit)
      } finally {
        spy.mockRestore()
      }
    },
  ]),
  [
    'a captured reference taken at module load',
    () => {
      capturedBeforeTests(WARNING)
    },
  ],
  [
    'a captured reference rebound inside a spy',
    () => {
      const bound = console.error.bind(console)
      const spy = vi.spyOn(console, 'error').mockImplementation(noop)
      bound(WARNING)
      spy.mockRestore()
    },
  ],
]

// These leave the muting in force for the tests after them; the recorder must still see every call.
const LEAKING_FORMS: Array<[string, Form]> = [
  [
    'console.error = () => {} left in place',
    () => {
      console.error = noop
      emit()
    },
  ],
  [
    "vi.stubGlobal('console', ...) left in place",
    () => {
      attempt(() => vi.stubGlobal('console', { ...console, error: noop }))
      emit()
    },
  ],
  [
    'globalThis.console = ... left in place',
    () => {
      globalThis.console = { ...console, error: noop }
      emit()
    },
  ],
  [
    'a muting spy never restored',
    () => {
      vi.spyOn(console, 'error').mockImplementation(noop)
      emit()
    },
  ],
]

export function registerMuteFormTests(): void {
  it('control: a spy that calls through and its assertions keep working', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(noop)
    console.error('a message that is not the warning', 42)
    expect(console.error).toBe(console.error)
    expect(vi.isMockFunction(console.error)).toBe(true)
    expect(console.error).toHaveBeenCalledTimes(1)
    expect(vi.mocked(console.error).mock.calls[0]).toEqual([
      'a message that is not the warning',
      42,
    ])
    expect(spy).toHaveBeenCalledWith('a message that is not the warning', 42)
    vi.mocked(console.error).mockRestore()
    expect(vi.isMockFunction(console.error)).toBe(false)
  })

  it('control: replacing or redefining the global console is refused, never silent', () => {
    expect(() => vi.stubGlobal('console', {})).toThrow(TypeError)
    expect(() => Object.defineProperty(globalThis, 'console', { value: {} })).toThrow(TypeError)
    expect(() => vi.spyOn(globalThis, 'console', 'get')).toThrow(TypeError)
    vi.unstubAllGlobals()
    expect(console.error).toBeTypeOf('function')
  })

  for (const [label, form] of FORMS) it(`mute: ${label}`, ({ task }) => form(task))
  for (const [label, form] of LEAKING_FORMS) it(`mute: ${label}`, ({ task }) => form(task))
}
