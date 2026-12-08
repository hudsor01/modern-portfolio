import { vi } from 'vitest'

// Shared doubles for tests that mock `@/lib/chunk-recovery` (the error boundaries and
// ChunkRecoveryProvider). The `vi.mock` call stays in each test file (hoisted per file); its factory
// loads this module with `await import('@/lib/__tests__/_shared/chunk-recovery-mocks')`, and the test
// imports the same instance statically to assert on it. Imports nothing from src, so a mock factory
// can load it without a cycle.

export const chunkRecoveryMocks = {
  reportChunkFailure: vi.fn(),
  resolveChunkRecovery: vi.fn(),
  reloadPage: vi.fn(),
}

export function resetChunkRecoveryMocks() {
  for (const mock of Object.values(chunkRecoveryMocks)) mock.mockReset()
}

// What a Turbopack script-chunk failure throws in every engine (38-RESEARCH Q3).
export function chunkError() {
  const error = new Error('Failed to load chunk /_next/static/chunks/abc.js from module 1')
  error.name = 'ChunkLoadError'
  return error
}
