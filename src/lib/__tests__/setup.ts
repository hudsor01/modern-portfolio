import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { installRendererWarningRecorder } from './_shared/renderer-warning'

// Record React's multiple-renderers warning (always forwarding to the real console.error) and
// fail the run on the first one: see _shared/renderer-warning.ts. The handle returned here is the only
// way to reach the recorder's state; nothing is exported from this file.
const guard = installRendererWarningRecorder()

// Runs only when the file has a test to run; a warning recorded before it (collection) or in a file with
// no running test raises an uncaught error instead (see the recorder).
beforeAll(() => {
  guard.start()
})

afterEach(async () => {
  // Before clearing mocks: a spy that survived the test must not be able to swallow the probe's call record.
  guard.assertIntact()
  vi.clearAllMocks()
  // Testing Library only auto-registers cleanup when Vitest globals are on (they are
  // not here), so unmount every rendered tree after each jsdom test. Without this, a
  // file's last tree stays mounted and React's scheduler can run queued work after
  // the jsdom environment is torn down ("ReferenceError: window is not defined" as an
  // unhandled error, reproduced under build load in blog-list.test.tsx).
  if (typeof document !== 'undefined') {
    const { cleanup } = await import('@testing-library/react')
    cleanup()
  }
  guard.failAfterTest()
})

// Setup-file hooks register before the test file's, and after-hooks run in reverse, so this
// runs after the file's own afterAll: it catches a warning raised there or after the last afterEach,
// and, because recorded warnings are kept, one that `it.fails` turned into a pass.
afterAll(() => {
  guard.failAfterFile()
  guard.assertIntact()
})
