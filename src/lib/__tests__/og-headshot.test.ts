// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const PHOTO = join(process.cwd(), 'public/images/richard.jpg')

afterEach(() => {
  vi.resetModules()
  vi.doUnmock('node:fs/promises')
})

describe('loadOgHeadshot', () => {
  it('resolves to a JPEG data URI of the headshot bytes', async () => {
    const { loadOgHeadshot } = await import('@/lib/og-headshot')
    const uri = await loadOgHeadshot()
    const prefix = 'data:image/jpeg;base64,'
    expect(uri.startsWith(prefix)).toBe(true)
    const bytes = Buffer.from(uri.slice(prefix.length), 'base64')
    expect(bytes.equals(readFileSync(PHOTO))).toBe(true)
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8])
  })

  it('returns the same promise on a second call and reads once', async () => {
    const readFile = vi.fn(async (...args: unknown[]) => {
      const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
      return real.readFile(args[0] as string)
    })
    vi.doMock('node:fs/promises', () => ({ readFile }))
    const { loadOgHeadshot } = await import('@/lib/og-headshot')
    const first = loadOgHeadshot()
    expect(loadOgHeadshot()).toBe(first)
    await first
    expect(readFile).toHaveBeenCalledTimes(1)
  })

  it('rejects when the read fails and retries on the next call', async () => {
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
    const { loadOgHeadshot } = await import('@/lib/og-headshot')
    await expect(loadOgHeadshot()).rejects.toThrow('ENOENT')
    await expect(loadOgHeadshot()).resolves.toMatch(/^data:image\/jpeg;base64,/)
  })
})
