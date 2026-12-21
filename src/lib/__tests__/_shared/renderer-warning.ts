/**
 * Suite-wide guard against React's "Detected multiple renderers concurrently rendering the same context
 * provider" warning. renderer-warning-runner.ts (the Vitest runner named in vitest.config.mts) installs the
 * recorder before any setup file or test module loads and fails the test, and at the end the file, that
 * recorded a match. The recorder always forwards to whatever console.error currently is.
 *
 * What it protects against: ordinary test code hiding the warning through `console` (spies in any layout,
 * assignment, defineProperty, Reflect, Object.assign, aliases, helper modules, replacing the global console
 * with any value, vi.stubGlobal, mock APIs, it.fails, skipped files, hooks in the test file), in node and
 * jsdom. Why a runtime guarantee and not a source scan: a test can silence console.error in more ways than
 * any scan of its source can list. So every one of them lands below the recorder:
 * - `globalThis.console` is a non-configurable accessor whose getter returns a recording Proxy over the real
 *   console. `vi.stubGlobal('console', …)`, `Object.defineProperty(globalThis, 'console', …)` and a spy on the
 *   accessor throw (Cannot redefine property) instead of replacing it; `globalThis.console = x` runs the
 *   setter, which wraps x (an object, a function or a primitive, whatever its `error` property or
 *   prototype looks like) in the same kind of Proxy.
 * - Each console Proxy has a fresh, empty target and forwards every trap to the object it stands for, so no
 *   Proxy invariant can be tripped by a hostile object (a non-configurable, non-writable `error`, a frozen
 *   object, a throwing getter). Its `get` returns, for `error`, a Proxy over whatever `error` currently is, with
 *   an `apply` trap that records the call before running it. Spies, assignments, defineProperty, Reflect.set
 *   and Object.assign all write to the object behind the Proxy, so every later `console.error(...)` is
 *   recorded first, whatever the implementation, return value, once-queue or restore timing. The wrapper is
 *   cached per function, so `console.error === console.error`, and it forwards every property, so
 *   `expect(console.error)`, `vi.mocked(console.error)`, `vi.isMockFunction(console.error)` and
 *   `console.error.mockRestore()` keep working on a spied console.error. When `error` is not a function
 *   (`= undefined`, `delete console.error`) the read yields a recording callable that throws the TypeError the
 *   call would have thrown, so React's call is recorded instead of failing before it records.
 * - The recording path uses only values captured when this module loads (before any test runs): uncurried
 *   built-ins, a private message string (never a RegExp, which `compile` could rewrite), no `instanceof`
 *   (`Symbol.hasInstance` is patchable), no `[[Set]]` on an Array (a setter on Array.prototype would see it:
 *   messages are defined with null-prototype descriptors) and null-prototype handlers and descriptors (a
 *   property added to Object.prototype is never read).
 * - The only export that does anything is `installRendererWarningRecorder`, callable once per realm; it
 *   returns a handle the runner keeps in its own closure, so ordinary test code cannot drain or reset what was recorded
 *   (a second evaluation of this module, e.g. after vi.resetModules, throws on install).
 * - The report does not depend on hooks a test can reach. The runner (outside the suite's hook arrays and
 *   outside every test's context) checks the recorder after each test (onAfterRunTask), and at the end of the
 *   file (onAfterRunSuite, which also runs for a file whose tests are all skipped and covers a warning raised
 *   at collection, in a hook or in a beforeAll cleanup), and marks the test or file failed in its result.
 *   Recorded warnings are kept, so `it.fails` cannot turn the failure into a pass, and nothing depends on a
 *   process listener (`uncaughtException`) or a timer.
 * - The guard's own probe is identified by a private object created at install, compared with `===` and
 *   honoured only while the runner is probing, so no message text can hide a call.
 *
 * A reference taken before the install cannot occur for React's warning: React reads `console.error` when it
 * warns (`console.error("Detected multiple renderers …")` in react-dom-client / react-dom-server
 * `*.development.js`, a string literal). The one capture it makes, `prevError = console.error` in
 * disableLogs/reenableLogs while it renders a component to describe a stack frame, takes the wrapper (a read
 * through the Proxy) and writes it back.
 *
 * Limits (not defended; apart from the last, they need code that attacks the guard or the runner instead of
 * using `console`, and anyone able to write that can equally delete the guard): mutating Vitest task, result or file objects or runner
 * internals; tampering with built-in prototypes or the worker process; a second copy of React evaluated with its own console binding;
 * another realm (a `vm` context, jsdom's inner window) with its own console; exhausting the stack around
 * the call; a warning raised after the runner has finished the file, such as a late timer or the teardown of a worker-scoped test.extend fixture.
 */
const WARNING_TEXT = 'Detected multiple renderers concurrently rendering the same context provider'

// A copy for the guard test (a primitive: nothing a test does to the export reaches the recorder's own).
export const RENDERER_WARNING_TEXT: string = WARNING_TEXT

type Call = (self: unknown, ...args: unknown[]) => unknown
type AnyFunction = (...args: unknown[]) => unknown

// Primordials: taken now, so a later spy or patch of the built-ins cannot change what the recorder does.
const uncurry = Function.prototype.bind.bind(Function.prototype.call) as unknown as (
  fn: object
) => Call
const stringIndexOf = uncurry(String.prototype.indexOf)
const weakMapGet = uncurry(WeakMap.prototype.get)
const weakMapSet = uncurry(WeakMap.prototype.set)
const weakSetHas = uncurry(WeakSet.prototype.has)
const weakSetAdd = uncurry(WeakSet.prototype.add)
const reflectApply = Reflect.apply
const reflectGet = Reflect.get
const reflectSet = Reflect.set
const reflectHas = Reflect.has
const reflectDelete = Reflect.deleteProperty
const reflectDefine = Reflect.defineProperty
const reflectDescriptor = Reflect.getOwnPropertyDescriptor
const reflectOwnKeys = Reflect.ownKeys
const reflectGetPrototype = Reflect.getPrototypeOf
const reflectSetPrototype = Reflect.setPrototypeOf
const objectCreate = Object.create
const objectAssign = Object.assign
const objectGetDescriptor = Object.getOwnPropertyDescriptor
const objectDefine = Object.defineProperty
const ProxyCtor = Proxy
const box = Object
const ErrorCtor = Error
const TypeErrorCtor = TypeError
const toText = String

// Closure state: no export and no property of a global reaches it.
const messages: string[] = []
let count = 0
let probing = false
let probeSeen = false
let installed = false
// Private to this module evaluation; the runner's probe passes it as the only argument.
const probeToken = objectCreate(null) as object

// Wrappers made here, and the wrapper made for each function, so identity is stable.
const recordingFunctions = new WeakSet<object>()
const wrapperOf = new WeakMap<object, AnyFunction>()
const recordingConsoles = new WeakSet<object>()

/** A null-prototype object: nothing added to Object.prototype can be read through it. */
function bare<T extends object>(source: T): T {
  return objectAssign(objectCreate(null), source) as T
}

function text(value: unknown): string {
  try {
    return typeof value === 'string' ? value : toText(value)
  } catch {
    return ''
  }
}

/** Keeps the problem. Defined as an own property, so a setter on Array.prototype never sees the write. */
function flag(message: string): void {
  reflectDefine(
    messages,
    count,
    bare({ value: message, writable: true, enumerable: true, configurable: true })
  )
  count++
}

/** Records the call; true when it was the guard's own probe, which must not run the target. */
function record(args: unknown[]): boolean {
  try {
    if (probing && args.length === 1 && args[0] === probeToken) {
      probeSeen = true
      return true
    }
    let message = ''
    for (let index = 0; index < args.length; index++) {
      if (index > 0) message += ' '
      message += text(args[index])
    }
    if (stringIndexOf(message, WARNING_TEXT) !== -1) flag(message)
  } catch (cause) {
    flag(`the recorder failed while recording a console.error call: ${text(cause)}`)
  }
  return false
}

function recording(value: unknown): AnyFunction {
  if (weakSetHas(recordingFunctions, value as object)) return value as AnyFunction
  let wrapper = weakMapGet(wrapperOf, value) as AnyFunction | undefined
  if (!wrapper) {
    wrapper = new ProxyCtor(
      value as AnyFunction,
      bare({
        apply(target: AnyFunction, thisArg: unknown, args: unknown[]) {
          if (record(args)) return undefined
          return reflectApply(target, thisArg, args)
        },
      })
    )
    weakMapSet(wrapperOf, value, wrapper)
    weakSetAdd(recordingFunctions, wrapper)
  }
  return wrapper
}

/** What a read of a missing or non-callable `console.error` yields: a call is recorded, then fails as it would. */
const notCallable = recording(() => {
  throw new TypeErrorCtor('console.error is not a function')
})

function errorProperty(value: unknown): unknown {
  return typeof value === 'function' ? recording(value) : notCallable
}

function consoleHandler(assigned: object): ProxyHandler<object> {
  return bare({
    get(_target: object, prop: string | symbol) {
      let value: unknown
      try {
        value = reflectGet(assigned, prop, assigned)
      } catch (cause) {
        if (prop === 'error') flag(`console.error could not be read: ${text(cause)}`)
        throw cause
      }
      return prop === 'error' ? errorProperty(value) : value
    },
    set: (_target: object, prop: string | symbol, value: unknown) =>
      reflectSet(assigned, prop, value, assigned),
    has: (_target: object, prop: string | symbol) => reflectHas(assigned, prop),
    deleteProperty: (_target: object, prop: string | symbol) => reflectDelete(assigned, prop),
    // A non-configurable definition is refused (a TypeError for Object.defineProperty): the Proxy's own target
    // is empty, so it could not honour the invariant, and it would make the property unredefinable.
    defineProperty: (_target: object, prop: string | symbol, descriptor: PropertyDescriptor) =>
      descriptor.configurable === false ? false : reflectDefine(assigned, prop, bare(descriptor)),
    getOwnPropertyDescriptor(_target: object, prop: string | symbol) {
      const descriptor = reflectDescriptor(assigned, prop)
      return descriptor && bare({ ...descriptor, configurable: true })
    },
    ownKeys: () => reflectOwnKeys(assigned),
    getPrototypeOf: () => reflectGetPrototype(assigned),
    setPrototypeOf: (_target: object, prototype: object | null) =>
      reflectSetPrototype(assigned, prototype),
    preventExtensions: () => false,
  })
}

/**
 * What a Proxy forwards to for an assigned value: the object or function itself; a primitive boxed, so
 * `console.error` resolves on its prototype exactly as it would unwrapped (a method put on Number.prototype
 * still runs, after the recorder); null and undefined stand for an object with no properties, so a call is
 * recorded and then fails with the TypeError it would have thrown.
 */
function standIn(value: unknown): object {
  if ((typeof value === 'object' && value !== null) || typeof value === 'function') {
    return value as object
  }
  return value === null || value === undefined ? objectCreate(null) : box(value)
}

function recordingConsole<T>(value: T): T {
  if (weakSetHas(recordingConsoles, value as object)) return value
  const wrapped = new ProxyCtor(objectCreate(null), consoleHandler(standIn(value)))
  weakSetAdd(recordingConsoles, wrapped)
  return wrapped as unknown as T
}

/** What the runner holds: the only way to reach the recorder's state. */
export interface RendererWarningGuard {
  /** How many warnings have been recorded in this realm so far. */
  recorded(): number
  /** The first warning recorded at or after `cursor`, or '' when there is none. */
  firstSince(cursor: number): string
  /**
   * Runtime check: a probe sent through `console.error` must reach the recorder, i.e. the global is still
   * the recording Proxy and calling it still passes through it.
   */
  assertIntact(): void
}

/** Puts the recording Proxy on `globalThis.console`; callable once, returns the guard's only handle. */
export function installRendererWarningRecorder(): RendererWarningGuard {
  if (installed || objectGetDescriptor(globalThis, 'console')?.get) {
    throw new ErrorCtor('The renderer-warning recorder is already installed in this realm')
  }
  installed = true
  let current: unknown = recordingConsole(globalThis.console)
  objectDefine(
    globalThis,
    'console',
    bare({
      configurable: false,
      enumerable: false,
      get: () => current,
      set: (next: unknown) => {
        current = recordingConsole(next)
      },
    })
  )
  return {
    recorded: () => count,
    firstSince: (cursor) => (cursor < count ? (messages[cursor] as string) : ''),
    assertIntact() {
      probeSeen = false
      probing = true
      try {
        console.error(probeToken as unknown as string)
      } catch (cause) {
        throw new ErrorCtor(
          'console.error cannot be called: the renderer-warning recorder is gone',
          {
            cause,
          }
        )
      } finally {
        probing = false
      }
      const reached = probeSeen
      probeSeen = false
      if (!reached) {
        throw new ErrorCtor(
          'A probe sent through console.error did not reach the renderer-warning recorder: the recorder is not installed'
        )
      }
    },
  }
}
