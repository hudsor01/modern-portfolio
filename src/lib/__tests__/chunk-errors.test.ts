// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  chunkReloadKey,
  decideChunkRecovery,
  isChunkLoadError,
  isModuleFactoryMissing,
  isOwnChunkLoadError,
  isStatefulPath,
  RELOAD_WINDOW_MS,
} from '@/lib/chunk-errors'

const FACTORY =
  'Module 5 was instantiated because it was required from module 9, but the module factory is not available.'

function chunkError(message = 'Failed to load chunk /a.js from module 1') {
  const error = new Error(message)
  error.name = 'ChunkLoadError'
  return error
}

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  const setItem = vi.fn((key: string, value: string) => {
    map.set(key, value)
  })
  const getItem = vi.fn((key: string) => map.get(key) ?? null)
  return { map, getItem, setItem }
}

describe('isChunkLoadError', () => {
  it('matches the ChunkLoadError name with any message', () => {
    expect(isChunkLoadError(chunkError('anything'))).toBe(true)
  })

  it.each([
    'Failed to load chunk /_next/static/chunks/a.js from module 12',
    'Loading chunk 123 failed.',
    'Loading CSS chunk 4 failed',
    'Chunk load failed',
    'Failed to fetch dynamically imported module: https://x/a.js',
    'error loading dynamically imported module: https://x/a.js',
    'Importing a module script failed.',
    FACTORY,
  ])('matches message %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true)
  })

  it('matches plain objects and strings', () => {
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'x' })).toBe(true)
    expect(isChunkLoadError('Failed to load chunk x from module 1')).toBe(true)
  })

  it('unwraps one level of cause', () => {
    expect(isChunkLoadError(new Error('wrapped', { cause: chunkError() }))).toBe(true)
  })

  it('rejects unrelated values and a cause two levels deep', () => {
    expect(isChunkLoadError(new Error('boom'))).toBe(false)
    expect(isChunkLoadError(new TypeError('Load failed'))).toBe(false)
    expect(isChunkLoadError('NetworkError when attempting to fetch resource.')).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
    expect(isChunkLoadError(42)).toBe(false)
    expect(isChunkLoadError({})).toBe(false)
    const deep = new Error('outer', { cause: new Error('mid', { cause: chunkError() }) })
    expect(isChunkLoadError(deep)).toBe(false)
  })
})

describe('isOwnChunkLoadError', () => {
  it('accepts the runtime ChunkLoadError and the factory skew error', () => {
    const named = Object.assign(new Error('anything'), { name: 'ChunkLoadError' })
    expect(isOwnChunkLoadError(named)).toBe(true)
    expect(
      isOwnChunkLoadError(
        new Error(
          'Module 1 was instantiated because it was required from module 2, but the module factory is not available.'
        )
      )
    ).toBe(true)
  })

  it('accepts chunk wording only when it names one of our /_next/static/ files', () => {
    expect(
      isOwnChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://example.com/_next/static/chunks/a.js'
        )
      )
    ).toBe(true)
    expect(isOwnChunkLoadError('Loading chunk 7 failed. (error: /_next/static/chunks/7.js)')).toBe(
      true
    )
  })

  it("ignores other scripts' dynamic-import failures that isChunkLoadError would match", () => {
    const thirdParty = new TypeError(
      'Failed to fetch dynamically imported module: https://cdn.example.com/widget.mjs'
    )
    expect(isChunkLoadError(thirdParty)).toBe(true)
    expect(isOwnChunkLoadError(thirdParty)).toBe(false)
    expect(isOwnChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(false)
    expect(isOwnChunkLoadError(new Error('Network down'))).toBe(false)
    expect(isOwnChunkLoadError(undefined)).toBe(false)
  })
})

describe('isModuleFactoryMissing', () => {
  it('matches the factory wording directly and via cause', () => {
    expect(isModuleFactoryMissing(new Error(FACTORY))).toBe(true)
    expect(isModuleFactoryMissing(new Error('w', { cause: new Error(FACTORY) }))).toBe(true)
  })

  it('rejects a plain chunk load failure', () => {
    expect(isModuleFactoryMissing(chunkError())).toBe(false)
  })
})

describe('isStatefulPath', () => {
  it.each([
    ['/contact', true],
    ['/tools/pipeline-coverage-calculator', true],
    ['/tools/revops-maturity-scorecard', true],
    ['/tools', false],
    ['/contact/sent', false],
    ['/', false],
    ['/projects/cac-unit-economics', false],
  ])('%s -> %s', (path, expected) => {
    expect(isStatefulPath(path)).toBe(expected)
  })
})

describe('decideChunkRecovery', () => {
  const T = 1_800_000_000_000

  it('reloads once, writing the timestamp first', () => {
    const storage = fakeStorage()
    expect(decideChunkRecovery({ pathname: '/projects/a', now: T, storage })).toBe('reload')
    expect(storage.map.get(chunkReloadKey('/projects/a'))).toBe(String(T))
  })

  it('prompts inside the window and reloads again once it is spent', () => {
    const storage = fakeStorage()
    decideChunkRecovery({ pathname: '/projects/a', now: T, storage })
    expect(decideChunkRecovery({ pathname: '/projects/a', now: T + 60_000, storage })).toBe(
      'prompt'
    )
    expect(
      decideChunkRecovery({ pathname: '/projects/a', now: T + RELOAD_WINDOW_MS, storage })
    ).toBe('reload')
    expect(storage.map.get(chunkReloadKey('/projects/a'))).toBe(String(T + RELOAD_WINDOW_MS))
  })

  it('keys per path', () => {
    const storage = fakeStorage()
    decideChunkRecovery({ pathname: '/projects/a', now: T, storage })
    expect(decideChunkRecovery({ pathname: '/projects/b', now: T + 1, storage })).toBe('reload')
  })

  it('prompts on malformed or future timestamps', () => {
    const bad = fakeStorage({ [chunkReloadKey('/p')]: 'garbage' })
    expect(decideChunkRecovery({ pathname: '/p', now: T, storage: bad })).toBe('prompt')
    const future = fakeStorage({ [chunkReloadKey('/p')]: String(T + 5_000) })
    expect(decideChunkRecovery({ pathname: '/p', now: T, storage: future })).toBe('prompt')
  })

  it('prompts with null or throwing storage', () => {
    expect(decideChunkRecovery({ pathname: '/p', now: T, storage: null })).toBe('prompt')
    const setThrows = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
    }
    expect(decideChunkRecovery({ pathname: '/p', now: T, storage: setThrows })).toBe('prompt')
    const getThrows = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {},
    }
    expect(decideChunkRecovery({ pathname: '/p', now: T, storage: getThrows })).toBe('prompt')
  })

  it('always prompts on stateful paths without touching storage', () => {
    const storage = fakeStorage()
    expect(decideChunkRecovery({ pathname: '/contact', now: T, storage })).toBe('prompt')
    expect(decideChunkRecovery({ pathname: '/tools/x', now: T, storage })).toBe('prompt')
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.getItem).not.toHaveBeenCalled()
  })
})
