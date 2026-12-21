// @vitest-environment jsdom
import { it } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: React's real warning raised after the global console was replaced by one with
// a silent error, then put back. Only runs in a child process.
it('fixture: real warning under a replaced global console', async () => {
  const saved = globalThis.console
  globalThis.console = { ...saved, error: () => {} }
  await renderSharedContextFizzThenClient()
  globalThis.console = saved
})
