/**
 * Suite-wide guard against React's "Detected multiple renderers concurrently rendering the same context
 * provider" warning. setup.ts installs the recorder at load and fails the run when it recorded a match;
 * the recorder always forwards to whatever console.error currently is.
 *
 * Why a runtime guarantee and not a source scan: a test can silence console.error in more ways than any
 * scan of its source can list (spies with any implementation, plain assignment, defineProperty, Reflect,
 * Object.assign, a replaced global console, a helper module). So every one of them lands below the recorder:
 * - `globalThis.console` is a non-configurable accessor whose getter returns a recording Proxy over the real
 *   console. `vi.stubGlobal('console', …)`, `Object.defineProperty(globalThis, 'console', …)` and a spy on the
 *   accessor throw (Cannot redefine property) instead of replacing it; `globalThis.console = x` runs the
 *   setter, which wraps x (an object or a function, whatever its `error` property looks like) in the same
 *   kind of Proxy.
 * - Each console Proxy has a fresh, empty target and forwards every trap to the object it stands for, so no
 *   Proxy invariant can be tripped by a hostile object (a non-configurable, non-writable `error`, a frozen
 *   object, a throwing getter). Its `get` returns, for `error`, a Proxy over whatever `error` currently is, with
 *   an `apply` trap that records the call before running it. Spies, assignments, defineProperty, Reflect.set
 *   and Object.assign all write to the object behind the Proxy, so every later `console.error(...)` is
 *   recorded first, whatever the implementation, return value, once-queue or restore timing. The wrapper is
 *   cached per function, so `console.error === console.error`, and it forwards every property, so
 *   `expect(console.error)`, `vi.mocked(console.error)`, `vi.isMockFunction(console.error)` and
 *   `console.error.mockRestore()` keep working on a spied console.error.
 * - The recording path uses only primordials captured when this module loads (before any test runs), so a
 *   spy on Array.prototype.join, RegExp.prototype.test, WeakMap.prototype.get and the like cannot blind it.
 * - Nothing here is exported that can drain or reset what was recorded: the state lives in this module's
 *   closure and the only handle on it is the object `installRendererWarningRecorder()` returns, once, to
 *   setup.ts. A second evaluation of this module (vi.resetModules) has its own empty state and cannot install.
 * - Recorded warnings are kept until the file ends (afterEach reports each new one, afterAll reports all), so
 *   `it.fails`, which turns a throwing afterEach into a pass, still fails the file. A warning recorded while
 *   no test is running (at collection in a file whose tests are all skipped, or after the last hook) also
 *   schedules an uncaught error, which Vitest reports as a failed run.
 *
 * A reference taken before the install cannot occur for React's warning: React reads `console.error` when it
 * warns (`console.error(...)` in react-dom-client / react-dom-server `*.development.js`). The one capture it
 * makes, `prevError = console.error` in disableLogs/reenableLogs while it renders a component to describe a
 * stack frame, takes the wrapper (a read through the Proxy) and writes it back.
 *
 * Accepted limits: a different realm (a `vm` context, jsdom's inner window via `window.eval`) has its own
 * console that is not recorded; a warning raised after the worker process has already finished the file
 * (a timer that outlives it) can only be reported if the process is still alive to run the uncaught error.
 */
export const RENDERER_WARNING =
  /Detected multiple renderers concurrently rendering the same context provider/

// A message that matches RENDERER_WARNING and carries this token is the guard's own probe: the recorder
// notes it and neither stores it nor forwards it.
const PROBE_TOKEN = 'renderer-warning guard probe'
const PROBE_MESSAGE = `${PROBE_TOKEN}: Detected multiple renderers concurrently rendering the same context provider`

type Call = (self: unknown, ...args: unknown[]) => unknown
type AnyFunction = (...args: unknown[]) => unknown

// Primordials: taken now, so a later spy or patch of the built-ins cannot change what the recorder does.
const uncurry = Function.prototype.bind.bind(Function.prototype.call) as unknown as (
  fn: object
) => Call
const regExpExec = uncurry(RegExp.prototype.exec)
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
const ProxyCtor = Proxy
const ErrorCtor = Error
const toText = String
const startTimer = setTimeout

// Closure state: no export and no property of a global reaches it.
const problems: string[] = []
let reported = 0
let probeSeen = false
let running = false
let installed = false

// Wrappers made here, and the wrapper made for each function, so identity is stable.
const recordingFunctions = new WeakSet<object>()
const wrapperOf = new WeakMap<object, AnyFunction>()
const recordingConsoles = new WeakSet<object>()

function text(value: unknown): string {
  try {
    return toText(value instanceof ErrorCtor ? value.message : value)
  } catch {
    return ''
  }
}

/** Keeps the problem, and outside a running file also raises an uncaught error so the run still fails. */
function flag(message: string): void {
  problems[problems.length] = message
  if (running) return
  startTimer(() => {
    throw new ErrorCtor(`React multiple-renderers warning outside any test: ${message}`)
  }, 0)
}

/** Records the call; true when it was the guard's own probe, which must not run the target. */
function record(args: unknown[]): boolean {
  try {
    let message = ''
    for (let index = 0; index < args.length; index++) {
      if (index > 0) message += ' '
      message += text(args[index])
    }
    if (stringIndexOf(message, PROBE_TOKEN) !== -1) {
      probeSeen = true
      return true
    }
    if (regExpExec(RENDERER_WARNING, message) !== null) flag(message)
  } catch (cause) {
    flag(`the recorder failed while recording a console.error call: ${text(cause)}`)
  }
  return false
}

function recording(value: unknown): unknown {
  if (typeof value !== 'function' || weakSetHas(recordingFunctions, value)) return value
  let wrapper = weakMapGet(wrapperOf, value) as AnyFunction | undefined
  if (!wrapper) {
    wrapper = new ProxyCtor(value as AnyFunction, {
      apply(target, thisArg, args: unknown[]) {
        if (record(args)) return undefined
        return reflectApply(target, thisArg, args)
      },
    })
    weakMapSet(wrapperOf, value, wrapper)
    weakSetAdd(recordingFunctions, wrapper)
  }
  return wrapper
}

function consoleHandler(assigned: object): ProxyHandler<object> {
  return {
    get(_target, prop) {
      let value: unknown
      try {
        value = reflectGet(assigned, prop, assigned)
      } catch (cause) {
        if (prop === 'error') flag(`console.error could not be read: ${text(cause)}`)
        throw cause
      }
      return prop === 'error' ? recording(value) : value
    },
    set: (_target, prop, value) => reflectSet(assigned, prop, value, assigned),
    has: (_target, prop) => reflectHas(assigned, prop),
    deleteProperty: (_target, prop) => reflectDelete(assigned, prop),
    // A non-configurable definition is refused (a TypeError for Object.defineProperty): the Proxy's own target
    // is empty, so it could not honour the invariant, and it would make the property unredefinable.
    defineProperty: (_target, prop, descriptor) =>
      descriptor.configurable === false ? false : reflectDefine(assigned, prop, descriptor),
    getOwnPropertyDescriptor(_target, prop) {
      const descriptor = reflectDescriptor(assigned, prop)
      return descriptor && { ...descriptor, configurable: true }
    },
    ownKeys: () => reflectOwnKeys(assigned),
    getPrototypeOf: () => reflectGetPrototype(assigned),
    setPrototypeOf: (_target, prototype) => reflectSetPrototype(assigned, prototype),
    preventExtensions: () => false,
  }
}

function recordingConsole<T>(value: T): T {
  if (
    (typeof value !== 'object' && typeof value !== 'function') ||
    value === null ||
    weakSetHas(recordingConsoles, value)
  ) {
    return value
  }
  const wrapped = new ProxyCtor({}, consoleHandler(value as object))
  weakSetAdd(recordingConsoles, wrapped)
  return wrapped as unknown as T
}

/** What setup.ts holds: the only way to reach the recorder's state. */
interface RendererWarningGuard {
  /** A file's tests are about to run: from now on the file's own hooks report what was recorded. */
  start(): void
  /**
   * Runtime check: a probe sent through `console.error` must reach the recorder, i.e. the global is still
   * the recording Proxy and calling it still passes through it.
   */
  assertIntact(): void
  /** Throws when a warning was recorded since the last call. Recorded warnings are kept. */
  failAfterTest(): void
  /** Throws when any warning was recorded in the file. Everything after this is outside the file. */
  failAfterFile(): void
}

function failure(first: string, count: number): Error {
  return new Error(`React multiple-renderers warning: ${first} (${count} recorded)`)
}

/** Puts the recording Proxy on `globalThis.console`; callable once, returns the guard's only handle. */
export function installRendererWarningRecorder(): RendererWarningGuard {
  if (installed || Object.getOwnPropertyDescriptor(globalThis, 'console')?.get) {
    throw new Error('The renderer-warning recorder is already installed in this realm')
  }
  installed = true
  let current: unknown = recordingConsole(globalThis.console)
  Object.defineProperty(globalThis, 'console', {
    configurable: false,
    enumerable: false,
    get: () => current,
    set: (next: unknown) => {
      current = recordingConsole(next)
    },
  })
  return {
    start() {
      running = true
    },
    assertIntact() {
      probeSeen = false
      try {
        console.error(PROBE_MESSAGE)
      } catch (cause) {
        probeSeen = false
        throw new Error('console.error cannot be called: the renderer-warning recorder is gone', {
          cause,
        })
      }
      const reached = probeSeen
      probeSeen = false
      if (!reached) {
        throw new Error(
          'A probe sent through console.error did not reach the renderer-warning recorder: the recorder is not installed'
        )
      }
    },
    failAfterTest() {
      if (problems.length <= reported) return
      const first = problems[reported] as string
      const count = problems.length - reported
      reported = problems.length
      throw failure(first, count)
    },
    failAfterFile() {
      running = false
      if (problems.length > 0) throw failure(problems[0] as string, problems.length)
    },
  }
}
