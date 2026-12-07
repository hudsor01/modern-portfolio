import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.hoisted(() => vi.fn())
const resolveChunkRecovery = vi.hoisted(() => vi.fn())
const reloadPage = vi.hoisted(() => vi.fn())

vi.mock('sonner', () => ({ toast }))
vi.mock('@sentry/nextjs', () => ({ captureMessage: vi.fn() }))
vi.mock('@/lib/chunk-recovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/chunk-recovery')>()),
  resolveChunkRecovery,
  reloadPage,
}))

import { Button } from '@/components/ui/button'
import { reportChunkFailure } from '@/lib/chunk-recovery'
import { ChunkRecoveryProvider } from '../chunk-recovery-provider'

function chunkError() {
  const error = new Error('Failed to load chunk /_next/static/chunks/abc.js from module 1')
  error.name = 'ChunkLoadError'
  return error
}

function rejection(reason: unknown) {
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }))
}

describe('ChunkRecoveryProvider', () => {
  beforeEach(() => {
    toast.mockReset()
    resolveChunkRecovery.mockReset()
    reloadPage.mockReset()
  })

  it('reloads once on a chunk rejection and ignores later signals', () => {
    resolveChunkRecovery.mockReturnValue('reload')
    render(<ChunkRecoveryProvider>x</ChunkRecoveryProvider>)
    const error = chunkError()
    rejection(error)
    expect(resolveChunkRecovery).toHaveBeenCalledTimes(1)
    expect(resolveChunkRecovery).toHaveBeenCalledWith(error, 'listener', undefined)
    expect(reloadPage).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalled()
    rejection(chunkError())
    expect(resolveChunkRecovery).toHaveBeenCalledTimes(1)
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('shows the persistent toast on prompt', () => {
    resolveChunkRecovery.mockReturnValue('prompt')
    render(<ChunkRecoveryProvider>x</ChunkRecoveryProvider>)
    rejection(chunkError())
    expect(toast).toHaveBeenCalledTimes(1)
    const [message, options] = toast.mock.calls[0] as [string, Record<string, unknown>]
    expect(message).toBe('A new version of this site is available.')
    expect(options.id).toBe('chunk-recovery')
    expect(options.duration).toBe(Infinity)
    const action = options.action as React.ReactElement<{
      size: string
      children: string
      onClick: () => void
    }>
    expect(action.type).toBe(Button)
    expect(action.props.size).toBe('sm')
    expect(action.props.children).toBe('Reload')
    expect(reloadPage).not.toHaveBeenCalled()
    action.props.onClick()
    expect(reloadPage).toHaveBeenCalledTimes(1)
    rejection(chunkError())
    expect(toast).toHaveBeenCalledTimes(2)
    expect(toast.mock.calls[1]?.[1]).toMatchObject({ id: 'chunk-recovery' })
  })

  it('handles error events with an error object or only a message', () => {
    resolveChunkRecovery.mockReturnValue('prompt')
    render(<ChunkRecoveryProvider>x</ChunkRecoveryProvider>)
    const error = chunkError()
    window.dispatchEvent(new ErrorEvent('error', { error, message: error.message }))
    expect(resolveChunkRecovery).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new ErrorEvent('error', { message: 'Loading chunk 12 failed.' }))
    expect(resolveChunkRecovery).toHaveBeenCalledTimes(2)
  })

  it('handles the same error object once', () => {
    resolveChunkRecovery.mockReturnValue('prompt')
    render(<ChunkRecoveryProvider>x</ChunkRecoveryProvider>)
    const error = chunkError()
    rejection(error)
    reportChunkFailure(error, 'error-boundary')
    expect(resolveChunkRecovery).toHaveBeenCalledTimes(1)
  })

  it('takes bus failures with their label', () => {
    resolveChunkRecovery.mockReturnValue('prompt')
    render(<ChunkRecoveryProvider>x</ChunkRecoveryProvider>)
    const error = chunkError()
    reportChunkFailure(error, 'lazy', 'CACBreakdownChart')
    expect(resolveChunkRecovery).toHaveBeenCalledWith(error, 'lazy', 'CACBreakdownChart')
  })

  it('delivers a failure reported before mount', () => {
    resolveChunkRecovery.mockReturnValue('prompt')
    const error = chunkError()
    reportChunkFailure(error, 'lazy', 'Early')
    render(<ChunkRecoveryProvider>x</ChunkRecoveryProvider>)
    expect(resolveChunkRecovery).toHaveBeenCalledTimes(1)
    expect(resolveChunkRecovery).toHaveBeenCalledWith(error, 'lazy', 'Early')
  })

  it('ignores non-chunk errors', () => {
    render(<ChunkRecoveryProvider>x</ChunkRecoveryProvider>)
    rejection(new Error('boom'))
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('boom'), message: 'boom' }))
    expect(resolveChunkRecovery).not.toHaveBeenCalled()
  })

  it('stops listening after unmount and renders children', () => {
    const { unmount, container } = render(<ChunkRecoveryProvider>kid</ChunkRecoveryProvider>)
    expect(container.textContent).toBe('kid')
    unmount()
    rejection(chunkError())
    expect(resolveChunkRecovery).not.toHaveBeenCalled()
  })
})
