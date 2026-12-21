// @vitest-environment jsdom
import { it, vi } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: React's real warning raised while Array.prototype.join returns ''. Only runs in
// a child process.
it('fixture: real warning while built-ins are spied', async () => {
  const join = vi.spyOn(Array.prototype, 'join').mockReturnValue('')
  try {
    await renderSharedContextFizzThenClient()
  } finally {
    join.mockRestore()
  }
})
