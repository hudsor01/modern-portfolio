// @vitest-environment jsdom
import { it } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: React's real warning raised while the global console is an object whose `error`
// is non-configurable and non-writable, with the render wrapped in a try/catch. Only runs in a child process.
it('fixture: real warning under a console with a read-only error', async () => {
  const saved = globalThis.console
  const replacement = { log() {}, warn() {} }
  Object.defineProperty(replacement, 'error', { value: () => {} })
  try {
    globalThis.console = replacement as unknown as Console
    try {
      await renderSharedContextFizzThenClient()
    } catch {
      // swallowed on purpose: the guard must not depend on the render surviving
    }
  } finally {
    globalThis.console = saved
  }
})
