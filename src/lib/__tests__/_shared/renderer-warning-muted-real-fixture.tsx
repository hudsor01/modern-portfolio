// @vitest-environment jsdom
import { type MockInstance, it, vi } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: React's real warning (a Fizz render, then a client render, of one context),
// raised while a spy mutes console.error and restored inside the test. Only runs in a child process.
it('fixture: real warning under a muting spy restored in the test', async () => {
  const spy: MockInstance<typeof console.error> = vi.spyOn(console, 'error')
  spy.mockImplementation(() => {})
  await renderSharedContextFizzThenClient()
  spy.mockRestore()
})
