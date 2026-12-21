// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'
import {
  withErrorHasInstance,
  withNonCallableError,
  withSelectiveArraySetters,
  withSuiteHooksRemoved,
  withUncaughtListenersSwapped,
} from './renderer-warning-tamper'

// Negative-control fixture: React's real warning (a Fizz render, then a client render, of one context) raised
// under each tampering while a spy mutes console.error. Each `real:` test must fail with the guard's message.
// Only runs in a child process.
async function underMutingSpy() {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await renderSharedContextFizzThenClient()
    expect(spy.mock.calls.flat().join(' ')).toContain('multiple renderers')
  } finally {
    spy.mockRestore()
  }
}

it('control: a render with a single renderer raises nothing', async () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    render(<p>one renderer</p>)
    expect(spy).not.toHaveBeenCalled()
  } finally {
    spy.mockRestore()
  }
})

it('real: Error[Symbol.hasInstance] always true', () => withErrorHasInstance(underMutingSpy))
it('real: selective setters on Array.prototype', () => withSelectiveArraySetters(underMutingSpy))
it('real: console.error undefined', () =>
  withNonCallableError('undefined', renderSharedContextFizzThenClient))
it('real: console.error deleted', () =>
  withNonCallableError('deleted', renderSharedContextFizzThenClient))
it('real: console.error a number', () =>
  withNonCallableError(42, renderSharedContextFizzThenClient))
it('real: suite hooks removed', ({ task }) => withSuiteHooksRemoved(task, underMutingSpy))
it('real: uncaughtException listeners swapped', () => withUncaughtListenersSwapped(underMutingSpy))
