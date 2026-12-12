import { vi } from 'vitest'

/** Mocks `node:fs/promises` so `readFile` passes through to the real one; returns the spy. */
export function mockCountingReadFile() {
  const readFile = vi.fn(async (...args: unknown[]) => {
    const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    return real.readFile(args[0] as string)
  })
  vi.doMock('node:fs/promises', () => ({ readFile }))
  return readFile
}

/** Mocks `node:fs/promises` so the first `readFile` rejects with ENOENT and later ones read for real. */
export function mockReadFileFailingOnce() {
  let calls = 0
  vi.doMock('node:fs/promises', async () => {
    const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    return {
      readFile: (path: string) => {
        calls++
        return calls === 1 ? Promise.reject(new Error('ENOENT')) : real.readFile(path)
      },
    }
  })
}
