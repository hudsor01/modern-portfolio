/**
 * Suite-wide guard against React's "Detected multiple renderers concurrently rendering the same
 * context provider" warning. setup.ts installs the recorder at load and fails the run when it
 * recorded a match; the recorder always forwards to the original console.error.
 */
export const RENDERER_WARNING =
  /Detected multiple renderers concurrently rendering the same context provider/

const recorded: string[] = []
const RECORDER = Symbol.for('modern-portfolio.renderer-warning-recorder')
// A message that matches RENDERER_WARNING and carries this token is the guard's own probe: the recorder
// notes it and neither stores it nor forwards it.
const PROBE_TOKEN = 'renderer-warning guard probe'
const PROBE_MESSAGE = `${PROBE_TOKEN}: Detected multiple renderers concurrently rendering the same context provider`
let probeSeen = false
let installedConsole: Console | undefined

function format(args: unknown[]): string {
  return args
    .map((arg) =>
      arg instanceof Error ? arg.message : typeof arg === 'string' ? arg : String(arg)
    )
    .join(' ')
}

/** Records the message when it is the renderer warning. Safe to hand to `mockImplementation`. */
export function recordRendererWarning(...args: unknown[]): void {
  const message = format(args)
  if (message.includes(PROBE_TOKEN)) {
    probeSeen = true
    return
  }
  if (RENDERER_WARNING.test(message)) recorded.push(message)
}

/** Returns the recorded warnings and clears the list. */
export function takeRendererWarnings(): string[] {
  return recorded.splice(0, recorded.length)
}

/** True when `fn` is the wrapper installRendererWarningRecorder put on console.error. */
export function isRendererWarningRecorder(fn: unknown): boolean {
  return typeof fn === 'function' && (fn as unknown as Record<symbol, unknown>)[RECORDER] === true
}

/**
 * Runtime check that nothing mutes the guard, whatever the spelling in the test source: `console` must still be
 * the object the recorder was installed on, and a probe message sent through `console.error` must reach the
 * recorder. A bare spy (calls through) and `mockImplementation(recordRendererWarning)` pass; a replaced
 * console, a replaced console.error and a spy whose implementation, return value or queued once-values swallow
 * the call fail. Called in setup.ts after every test and file, before mocks are cleared.
 */
export function assertRendererGuardIntact(): void {
  if (installedConsole !== undefined && globalThis.console !== installedConsole) {
    throw new Error(
      'The global console was replaced: the renderer-warning recorder no longer sees console.error'
    )
  }
  probeSeen = false
  console.error(PROBE_MESSAGE)
  const reached = probeSeen
  probeSeen = false
  if (!reached) {
    throw new Error(
      'console.error is muted or replaced (a probe did not reach the renderer-warning recorder): call through, or use mockImplementation(recordRendererWarning) and restore the spy'
    )
  }
}

/** Wraps console.error once with a plain function that records and always forwards. */
export function installRendererWarningRecorder(): void {
  if (isRendererWarningRecorder(console.error)) return
  installedConsole = console
  const original = console.error
  const wrapper = function recorder(this: unknown, ...args: unknown[]) {
    recordRendererWarning(...args)
    if (format(args).includes(PROBE_TOKEN)) return
    return original.apply(console, args)
  }
  Object.defineProperty(wrapper, RECORDER, { value: true })
  console.error = wrapper
}
