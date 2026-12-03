import { vi } from 'vitest'

// Factory body for `vi.mock('@/lib/logger', ...)` in server-infrastructure tests that only need
// a silent `logger`. The `vi.mock` call and its path stay in each test file (hoisted per file);
// the file passes `async () => (await import('./_api-fixtures')).silentLoggerModule()`.
export function silentLoggerModule() {
  return {
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      fatal: vi.fn(),
    },
  }
}
