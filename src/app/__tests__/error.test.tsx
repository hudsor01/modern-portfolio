import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const captureException = vi.hoisted(() => vi.fn())
vi.mock('@sentry/nextjs', () => ({ captureException }))
const reloadPage = vi.hoisted(() => vi.fn())
const reportChunkFailure = vi.hoisted(() => vi.fn())
const resolveChunkRecovery = vi.hoisted(() => vi.fn())
vi.mock('@/lib/chunk-recovery', () => ({ reportChunkFailure, resolveChunkRecovery, reloadPage }))

function chunkError() {
  const error = new Error('Failed to load chunk /_next/static/chunks/abc.js from module 1')
  error.name = 'ChunkLoadError'
  return error
}

function renderGlobal(error: Error, reset = vi.fn()) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    render(<GlobalError error={error} reset={reset} />)
  } finally {
    spy.mockRestore()
  }
  return reset
}

import ErrorPage from '../error'
import GlobalError from '../global-error'

describe('error boundaries', () => {
  afterEach(async () => {
    cleanup()
    captureException.mockClear()
    reportChunkFailure.mockReset()
    resolveChunkRecovery.mockReset()
    reloadPage.mockReset()
    // Let queued React scheduler tasks drain before the environment is torn down.
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('route error boundary renders one focusable main and one h1', () => {
    const reset = vi.fn()
    const error = new Error('x')
    const { container } = render(<ErrorPage error={error} reset={reset} />)

    const mains = container.querySelectorAll('main#main-content')
    expect(mains).toHaveLength(1)
    expect(mains[0]?.getAttribute('tabindex')).toBe('-1')

    const h1s = container.querySelectorAll('h1')
    expect(h1s).toHaveLength(1)
    expect(h1s[0]?.textContent).toBe('Something went wrong')
    expect(container.querySelectorAll('h2')).toHaveLength(0)

    expect(captureException).toHaveBeenCalledTimes(1)
    expect(captureException).toHaveBeenCalledWith(error)
  })

  it('global error boundary renders one focusable main and one h1', () => {
    const html = renderToStaticMarkup(<GlobalError error={new Error('x')} reset={vi.fn()} />)
    expect(html.match(/<main id="main-content" tabindex="-1"/g)).toHaveLength(1)
    expect(html.match(/<h1/g)).toHaveLength(1)
  })

  it('route boundary hands a chunk error to recovery after capturing it', () => {
    const error = chunkError()
    render(<ErrorPage error={error} reset={vi.fn()} />)
    expect(captureException).toHaveBeenCalledTimes(1)
    expect(reportChunkFailure).toHaveBeenCalledTimes(1)
    expect(reportChunkFailure).toHaveBeenCalledWith(error, 'error-boundary')
  })

  it('route boundary ignores non-chunk errors for recovery', () => {
    render(<ErrorPage error={new Error('x')} reset={vi.fn()} />)
    expect(captureException).toHaveBeenCalledTimes(1)
    expect(reportChunkFailure).not.toHaveBeenCalled()
  })

  it('global boundary reloads on a chunk error when recovery says reload', () => {
    resolveChunkRecovery.mockReturnValue('reload')
    const error = chunkError()
    renderGlobal(error)
    expect(resolveChunkRecovery).toHaveBeenCalledTimes(1)
    expect(resolveChunkRecovery).toHaveBeenCalledWith(error, 'global-error')
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('global boundary Try again hard-reloads for a chunk error on prompt', () => {
    resolveChunkRecovery.mockReturnValue('prompt')
    const reset = renderGlobal(chunkError())
    expect(reloadPage).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(reloadPage).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()
  })

  it('global boundary Try again resets for other errors', () => {
    const reset = renderGlobal(new Error('x'))
    expect(resolveChunkRecovery).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(reset).toHaveBeenCalledTimes(1)
    expect(reloadPage).not.toHaveBeenCalled()
  })
})
