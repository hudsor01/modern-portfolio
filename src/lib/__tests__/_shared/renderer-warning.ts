/**
 * Suite-wide guard against React's "Detected multiple renderers concurrently rendering the same
 * context provider" warning. setup.ts installs the recorder at load and fails the run when it
 * recorded a match; the recorder always forwards to whatever console.error currently is.
 *
 * Why a runtime guarantee and not a source scan: a test can silence console.error in more ways than any
 * scan of its source can list (spies with any implementation, plain assignment, defineProperty, Reflect,
 * Object.assign, a replaced global console, a helper module). So every one of them lands below the recorder:
 * - `globalThis.console` is a non-configurable accessor whose getter returns a Proxy over the real console.
 *   `vi.stubGlobal('console', …)`, `Object.defineProperty(globalThis, 'console', …)` and a spy on the
 *   accessor throw (Cannot redefine property) instead of replacing it; `globalThis.console = x` runs the
 *   setter, which wraps x in the same recording Proxy.
 * - The Proxy's `get` returns, for `error`, a Proxy over whatever `target.error` currently is, with an
 *   `apply` trap that records the call before running it. Spies, assignments, defineProperty, Reflect.set and
 *   Object.assign all write to the target, so every later `console.error(...)` is recorded first, whatever
 *   the implementation, return value, once-queue or restore timing. The wrapper is cached per function, so
 *   `console.error === console.error`, and it forwards every property, so `expect(console.error)`,
 *   `vi.mocked(console.error)`, `vi.isMockFunction(console.error)` and `console.error.mockRestore()` keep
 *   working on a spied console.error.
 * A reference taken before the install cannot occur for React's warning: React reads `console.error` when it
 * warns (`console.error(...)` in react-dom-client / react-dom-server `*.development.js`). The one capture it
 * makes, `prevError = console.error` in disableLogs/reenableLogs while it renders a component to describe a
 * stack frame, takes the wrapper (a read through the Proxy) and writes it back.
 */
export const RENDERER_WARNING =
  /Detected multiple renderers concurrently rendering the same context provider/

// A message that matches RENDERER_WARNING and carries this token is the guard's own probe: the recorder
// notes it and neither stores it nor forwards it.
const PROBE_TOKEN = 'renderer-warning guard probe'
const PROBE_MESSAGE = `${PROBE_TOKEN}: Detected multiple renderers concurrently rendering the same context provider`

interface RecorderState {
  recorded: string[]
  probeSeen: boolean
  installed: boolean
}

// Keyed on the global object, so a module evaluated twice in one realm still shares one recorder.
const STATE_KEY = Symbol.for('modern-portfolio.renderer-warning-state')
const holder = globalThis as unknown as Record<symbol, RecorderState | undefined>
const state: RecorderState = holder[STATE_KEY] ?? {
  recorded: [],
  probeSeen: false,
  installed: false,
}
holder[STATE_KEY] = state

type AnyFunction = (...args: unknown[]) => unknown

// Wrappers made here, and the wrapper made for each function, so identity is stable.
const recordingFunctions = new WeakSet<object>()
const wrapperOf = new WeakMap<object, AnyFunction>()
const recordingConsoles = new WeakSet<object>()

function text(value: unknown): string {
  try {
    return value instanceof Error ? value.message : String(value)
  } catch {
    return ''
  }
}

/** Records the call; true when it was the guard's own probe, which must not run the target. */
function record(args: unknown[]): boolean {
  const message = args.map(text).join(' ')
  if (message.includes(PROBE_TOKEN)) {
    state.probeSeen = true
    return true
  }
  if (RENDERER_WARNING.test(message)) state.recorded.push(message)
  return false
}

function recording(value: unknown): unknown {
  if (typeof value !== 'function' || recordingFunctions.has(value)) return value
  let wrapper = wrapperOf.get(value)
  if (!wrapper) {
    wrapper = new Proxy(value as AnyFunction, {
      apply(target, thisArg, args: unknown[]) {
        if (record(args)) return undefined
        return Reflect.apply(target, thisArg, args)
      },
    })
    wrapperOf.set(value, wrapper)
    recordingFunctions.add(wrapper)
  }
  return wrapper
}

const consoleHandler: ProxyHandler<Console> = {
  get(target, prop) {
    const value = Reflect.get(target, prop, target)
    return prop === 'error' ? recording(value) : value
  },
  // `error` stays configurable, or the `get` trap could not return the wrapper (Proxy invariant): a request to
  // make it non-configurable (Object.defineProperty, Object.freeze) is refused with a TypeError and changes nothing.
  defineProperty(target, prop, descriptor) {
    if (prop === 'error' && descriptor.configurable === false) return false
    return Reflect.defineProperty(target, prop, descriptor)
  },
}

function recordingConsole<T>(value: T): T {
  if (typeof value !== 'object' || value === null || recordingConsoles.has(value)) return value
  const wrapped = new Proxy(value as unknown as Console, consoleHandler)
  recordingConsoles.add(wrapped)
  return wrapped as unknown as T
}

/** Returns the recorded warnings and clears the list. */
export function takeRendererWarnings(): string[] {
  return state.recorded.splice(0, state.recorded.length)
}

/**
 * Runtime check, called in setup.ts after every test and file: a probe sent through `console.error` must
 * reach the recorder, i.e. the global is still the recording Proxy and calling it still passes through it.
 */
export function assertRendererGuardIntact(): void {
  state.probeSeen = false
  try {
    console.error(PROBE_MESSAGE)
  } catch (cause) {
    state.probeSeen = false
    throw new Error('console.error cannot be called: the renderer-warning recorder is gone', {
      cause,
    })
  }
  const reached = state.probeSeen
  state.probeSeen = false
  if (!reached) {
    throw new Error(
      'A probe sent through console.error did not reach the renderer-warning recorder: the recorder is not installed'
    )
  }
}

/** Puts the recording Proxy on `globalThis.console`, once per realm. */
export function installRendererWarningRecorder(): void {
  if (state.installed) return
  let current: unknown = recordingConsole(globalThis.console)
  Object.defineProperty(globalThis, 'console', {
    configurable: false,
    enumerable: false,
    get: () => current,
    set: (next: unknown) => {
      current = recordingConsole(next)
    },
  })
  state.installed = true
}
