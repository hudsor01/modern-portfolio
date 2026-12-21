// @vitest-environment jsdom
import { it } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: React's real warning raised while the global console is a function carrying
// a silent `error`. Only runs in a child process.
it('fixture: real warning under a function-typed global console', async () => {
  const saved = globalThis.console
  try {
    globalThis.console = Object.assign(() => {}, {
      log() {},
      warn() {},
      error() {},
    }) as unknown as Console
    await renderSharedContextFizzThenClient()
  } finally {
    globalThis.console = saved
  }
})
