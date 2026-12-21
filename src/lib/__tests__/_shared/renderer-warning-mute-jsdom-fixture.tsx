// @vitest-environment jsdom
import { registerMuteFormTests } from './renderer-warning-mute-forms'

// Negative-control fixture (jsdom): not matched by the `include` glob of vitest.config.mts, it only runs
// in the child Vitest process spawned by renderer-warning-guard.test.ts.
registerMuteFormTests()
