import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chunkReloadKey } from '@/lib/chunk-errors'
import {
  type ChunkFailureSource,
  captureChunkRecovery,
  onChunkFailure,
  reportChunkFailure,
  resolveChunkRecovery,
} from '@/lib/chunk-recovery'

const captureMessage = vi.hoisted(() => vi.fn())
vi.mock('@sentry/nextjs', () => ({ captureMessage }))

const SOURCES: ChunkFailureSource[] = ['listener', 'error-boundary', 'global-error', 'lazy']

function chunkError() {
  const error = new Error('Failed to load chunk /a.js from module 1')
  error.name = 'ChunkLoadError'
  return error
}

const unsubscribes: Array<() => void> = []

beforeEach(() => {
  window.history.replaceState({}, '', '/projects/a')
  sessionStorage.clear()
})

afterEach(() => {
  for (const off of unsubscribes.splice(0)) off()
  // Drain any failure still queued on the module-level bus.
  onChunkFailure(() => {})()
  vi.restoreAllMocks()
  sessionStorage.clear()
})

describe('captureChunkRecovery', () => {
  it('sends a tagged warning with pathname only', () => {
    window.history.replaceState({}, '', '/projects/cac-unit-economics?tab=channels')
    const error = chunkError()
    captureChunkRecovery('reload', { error, source: 'listener' })
    expect(captureMessage).toHaveBeenCalledTimes(1)
    expect(captureMessage).toHaveBeenCalledWith('Chunk failure recovery', {
      level: 'warning',
      tags: { chunk_recovery: 'reload', path: '/projects/cac-unit-economics' },
      extra: { source: 'listener', label: undefined, error: error.message },
    })
  })

  it('handles string errors and cuts long messages to 300 chars', () => {
    captureChunkRecovery('prompt', { error: 'not an error', source: 'lazy' })
    expect(captureMessage.mock.calls[0]?.[1].extra.error).toBe('not an error')
    captureChunkRecovery('prompt', { error: new Error('x'.repeat(2000)), source: 'lazy' })
    expect(captureMessage.mock.calls[1]?.[1].extra.error).toHaveLength(300)
  })

  it.each(SOURCES)('records source %s', (source) => {
    captureChunkRecovery('prompt', { error: chunkError(), source })
    expect(captureMessage.mock.calls[0]?.[1].extra.source).toBe(source)
  })
})

describe('resolveChunkRecovery', () => {
  it('reloads once then prompts, capturing each outcome', () => {
    expect(resolveChunkRecovery(chunkError(), 'lazy', 'CACBreakdownChart')).toBe('reload')
    expect(sessionStorage.getItem(chunkReloadKey('/projects/a'))).not.toBeNull()
    expect(captureMessage.mock.calls[0]?.[1].tags.chunk_recovery).toBe('reload')
    expect(captureMessage.mock.calls[0]?.[1].extra.label).toBe('CACBreakdownChart')
    expect(resolveChunkRecovery(chunkError(), 'lazy')).toBe('prompt')
    expect(captureMessage.mock.calls[1]?.[1].tags.chunk_recovery).toBe('prompt')
  })

  it('prompts on /contact', () => {
    window.history.replaceState({}, '', '/contact')
    expect(resolveChunkRecovery(chunkError(), 'listener')).toBe('prompt')
  })

  it('prompts when storage writes throw', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(resolveChunkRecovery(chunkError(), 'listener')).toBe('prompt')
  })

  it('prompts when the sessionStorage getter throws', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(resolveChunkRecovery(chunkError(), 'listener')).toBe('prompt')
  })
})

describe('failure bus', () => {
  it('queues a failure until a handler registers, delivering it once', () => {
    const error = chunkError()
    reportChunkFailure(error, 'lazy', 'X')
    const first = vi.fn()
    unsubscribes.push(onChunkFailure(first))
    expect(first).toHaveBeenCalledTimes(1)
    expect(first).toHaveBeenCalledWith(error, 'lazy', 'X')
    const second = vi.fn()
    unsubscribes.push(onChunkFailure(second))
    expect(second).not.toHaveBeenCalled()
  })

  it('stops reaching a handler after unsubscribe and queues for the next', () => {
    const handler = vi.fn()
    const off = onChunkFailure(handler)
    off()
    const error = chunkError()
    reportChunkFailure(error, 'error-boundary')
    expect(handler).not.toHaveBeenCalled()
    const next = vi.fn()
    unsubscribes.push(onChunkFailure(next))
    expect(next).toHaveBeenCalledWith(error, 'error-boundary', undefined)
  })

  it('delivers directly while a handler is registered', () => {
    const handler = vi.fn()
    unsubscribes.push(onChunkFailure(handler))
    const error = chunkError()
    reportChunkFailure(error, 'listener')
    expect(handler).toHaveBeenCalledWith(error, 'listener', undefined)
  })
})
