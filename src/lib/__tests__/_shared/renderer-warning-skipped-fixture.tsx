// @vitest-environment jsdom
import { it } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: the warning is raised while the file is collected and every test is skipped, so
// no hook of the suite-wide guard runs. Only runs in a child process.
await renderSharedContextFizzThenClient()

it.skip('fixture: skipped', () => {})
