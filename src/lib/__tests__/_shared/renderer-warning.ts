/**
 * Suite-wide guard against React's "Detected multiple renderers concurrently rendering the same
 * context provider" warning. setup.ts installs the recorder at load and fails the run when it
 * recorded a match; the recorder always forwards to the original console.error.
 */
export const RENDERER_WARNING =
  /Detected multiple renderers concurrently rendering the same context provider/

const recorded: string[] = []
const RECORDER = Symbol.for('modern-portfolio.renderer-warning-recorder')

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

/** Wraps console.error once with a plain function that records and always forwards. */
export function installRendererWarningRecorder(): void {
  if (isRendererWarningRecorder(console.error)) return
  const original = console.error
  const wrapper = function recorder(this: unknown, ...args: unknown[]) {
    recordRendererWarning(...args)
    return original.apply(console, args)
  }
  Object.defineProperty(wrapper, RECORDER, { value: true })
  console.error = wrapper
}
