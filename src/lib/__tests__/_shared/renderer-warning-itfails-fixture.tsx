// @vitest-environment jsdom
import { it } from 'vitest'
import { renderSharedContextFizzThenClient } from './renderer-warning-both-renderers'

// Negative-control fixture: `it.fails` turns the guard's afterEach error into a pass, so the file-level check
// has to fail the file. Only runs in a child process.
it.fails('fixture: real warning inside it.fails', renderSharedContextFizzThenClient)
