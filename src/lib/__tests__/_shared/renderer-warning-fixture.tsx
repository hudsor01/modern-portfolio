// @vitest-environment jsdom
import { it } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: not matched by the `include` glob of vitest.config.mts, it only runs
// in the child Vitest process spawned by renderer-warning-guard.test.ts.
it('fixture: shared context through both renderers', renderSharedContextFizzThenClient)
