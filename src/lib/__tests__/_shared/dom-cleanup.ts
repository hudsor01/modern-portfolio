import { afterEach, beforeEach } from 'vitest'
import { cleanup } from '@testing-library/react'

// Registers the render-cleanup hooks a jsdom component test repeats. Call it where the
// `beforeEach`/`afterEach` pair used to sit, inside the `describe` (hook order is call order).
// The afterEach also drains the queued React scheduler tasks before the environment is torn down.
export function registerDomCleanup() {
  beforeEach(() => cleanup())

  afterEach(async () => {
    cleanup()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}
