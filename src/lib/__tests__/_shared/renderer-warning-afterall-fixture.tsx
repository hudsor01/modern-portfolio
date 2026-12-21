// @vitest-environment jsdom
import { afterAll, it } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture for a warning raised after the file's last afterEach: the one test
// passes, the afterAll renders. Only runs in a child process.
it('fixture: afterAll warning', () => {})

afterAll(renderSharedContextFizzThenClient)
