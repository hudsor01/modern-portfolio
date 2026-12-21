import { afterAll, afterEach, vi } from 'vitest'
import {
  assertRendererGuardIntact,
  installRendererWarningRecorder,
  takeRendererWarnings,
} from './_shared/renderer-warning'

// Record React's multiple-renderers warning (always forwarding to the real console.error) and
// fail the run on the first one: see _shared/renderer-warning.ts.
installRendererWarningRecorder()

function failOnRendererWarning() {
  const found = takeRendererWarnings()
  if (found.length > 0) {
    throw new Error(`React multiple-renderers warning: ${found[0]} (${found.length} recorded)`)
  }
}

afterEach(async () => {
  // Before clearing mocks: a spy that survived the test must not be able to swallow the probe's call record.
  assertRendererGuardIntact()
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
  failOnRendererWarning()
})

// Setup-file hooks register before the test file's, and after-hooks run in reverse, so this
// runs after the file's own afterAll: it catches a warning raised there or after the last afterEach.
afterAll(() => {
  assertRendererGuardIntact()
  failOnRendererWarning()
})
