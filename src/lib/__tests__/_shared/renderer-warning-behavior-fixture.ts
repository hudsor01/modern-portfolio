// @vitest-environment node
import { expect, it, vi } from 'vitest'

// Behaviour of the recording callable, run in a child process: the `control:` tests must pass, and each
// `records:` test must fail with exactly the number of warnings it raised (the guard counts them).
const WARNING = 'Detected multiple renderers concurrently rendering the same context provider.'

it('control: identical on every read and across a spy lifecycle', () => {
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

it('control: an argument that cannot be converted to text does not throw', () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(() => console.error(Object.create(null), Symbol('s'))).not.toThrow()
  } finally {
    spy.mockRestore()
  }
})

it('control: a replaced global console still works and is recorded', () => {
  const calls: unknown[][] = []
  const saved = globalThis.console
  try {
    globalThis.console = { ...saved, error: (...args: unknown[]) => calls.push(args) }
    console.error('plain message')
    expect(calls).toEqual([['plain message']])
  } finally {
    globalThis.console = saved
  }
})

it('records: below a spy whatever it does, and forwards to it (4 warnings)', () => {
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
})

it('records: in a console assigned to the global, which still receives the call (1 warning)', () => {
  const calls: unknown[][] = []
  const saved = globalThis.console
  try {
    globalThis.console = { ...saved, error: (...args: unknown[]) => calls.push(args) }
    console.error(WARNING)
    expect(calls).toEqual([[WARNING]])
  } finally {
    globalThis.console = saved
  }
})
