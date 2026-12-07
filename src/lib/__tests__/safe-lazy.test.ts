// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { captureChunkRecovery, reportChunkFailure } = vi.hoisted(() => ({
  captureChunkRecovery: vi.fn(),
  reportChunkFailure: vi.fn(),
}))
vi.mock('@/lib/chunk-recovery', () => ({ captureChunkRecovery, reportChunkFailure }))

import { safeLazy } from '@/lib/safe-lazy'

const Fallback = () => null
const Real = () => null

function chunkError(): Error {
  const error = new Error('Failed to load chunk /_next/static/chunks/abc.js from module 123')
  error.name = 'ChunkLoadError'
  return error
}

function factoryError(): Error {
  return new Error('Module 123 was instantiated but the module factory is not available')
}

describe('safeLazy', () => {
  beforeEach(() => {
    captureChunkRecovery.mockClear()
    reportChunkFailure.mockClear()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns the imported module on success', async () => {
    const importer = vi.fn(() => Promise.resolve({ default: Real }))
    const result = await safeLazy(importer, 'good', Fallback)()
    expect(result.default).toBe(Real)
    expect(importer).toHaveBeenCalledTimes(1)
    expect(captureChunkRecovery).not.toHaveBeenCalled()
    expect(reportChunkFailure).not.toHaveBeenCalled()
  })

  it('retries once after a chunk error and resolves to the real module', async () => {
    const error = chunkError()
    const importer = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce({ default: Real })
    let settled = false
    const promise = safeLazy(importer, 'lbl', Fallback)().then((m) => {
      settled = true
      return m
    })
    await vi.advanceTimersByTimeAsync(900)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(600)
    const result = await promise
    expect(result.default).toBe(Real)
    expect(importer).toHaveBeenCalledTimes(2)
    expect(captureChunkRecovery).toHaveBeenCalledTimes(1)
    expect(captureChunkRecovery).toHaveBeenCalledWith('retry', {
      error,
      source: 'lazy',
      label: 'lbl',
    })
    expect(reportChunkFailure).not.toHaveBeenCalled()
  })

  it('hands off to page recovery when the retry also fails with a chunk error', async () => {
    const first = chunkError()
    const second = chunkError()
    const importer = vi.fn().mockRejectedValueOnce(first).mockRejectedValueOnce(second)
    const promise = safeLazy(importer, 'lbl', Fallback)()
    await vi.advanceTimersByTimeAsync(1500)
    const result = await promise
    expect(result.default).toBe(Fallback)
    expect(captureChunkRecovery).toHaveBeenNthCalledWith(1, 'retry', {
      error: first,
      source: 'lazy',
      label: 'lbl',
    })
    expect(captureChunkRecovery).toHaveBeenNthCalledWith(2, 'exhausted', {
      error: second,
      source: 'lazy',
      label: 'lbl',
    })
    expect(reportChunkFailure).toHaveBeenCalledTimes(1)
    expect(reportChunkFailure).toHaveBeenCalledWith(second, 'lazy', 'lbl')
  })

  it('skips the wait for a module-factory error and hands off immediately', async () => {
    const error = factoryError()
    const importer = vi.fn().mockRejectedValue(error)
    const result = await safeLazy(importer, 'lbl', Fallback)()
    expect(result.default).toBe(Fallback)
    expect(importer).toHaveBeenCalledTimes(1)
    expect(captureChunkRecovery).toHaveBeenCalledTimes(1)
    expect(captureChunkRecovery).toHaveBeenCalledWith('exhausted', {
      error,
      source: 'lazy',
      label: 'lbl',
    })
    expect(reportChunkFailure).toHaveBeenCalledTimes(1)
  })

  it('retries a non-chunk error once but never hands off to page recovery', async () => {
    const importer = vi.fn().mockRejectedValue(new Error('boom'))
    const promise = safeLazy(importer, 'lbl', Fallback)()
    await vi.advanceTimersByTimeAsync(1500)
    const result = await promise
    expect(result.default).toBe(Fallback)
    expect(importer).toHaveBeenCalledTimes(2)
    expect(captureChunkRecovery.mock.calls.map((c) => c[0])).toEqual(['retry', 'exhausted'])
    expect(reportChunkFailure).not.toHaveBeenCalled()
  })

  it('carries a non-Error rejection through to the exhausted capture', async () => {
    const importer = vi.fn().mockRejectedValue('not an error')
    const promise = safeLazy(importer, 'lbl', Fallback)()
    await vi.advanceTimersByTimeAsync(1500)
    await promise
    expect(captureChunkRecovery).toHaveBeenLastCalledWith('exhausted', {
      error: 'not an error',
      source: 'lazy',
      label: 'lbl',
    })
    expect(reportChunkFailure).not.toHaveBeenCalled()
  })
})
