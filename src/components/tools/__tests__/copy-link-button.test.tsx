import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CopyLinkButton } from '../copy-link-button'

const success = vi.fn()
const error = vi.fn()
vi.mock('@/hooks/use-sonner-toast', () => ({ useToast: () => ({ success, error }) }))

const FAILURE = "Couldn't copy the link. Copy it from the address bar instead."
const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function stubClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true })
}

describe('CopyLinkButton', () => {
  beforeEach(() => {
    success.mockClear()
    error.mockClear()
  })
  afterEach(() => {
    if (original) Object.defineProperty(navigator, 'clipboard', original)
    else Reflect.deleteProperty(navigator, 'clipboard')
    window.history.replaceState(null, '', '/')
  })

  it('renders a 48px (control-lg, over the 44px hit target) outline button in an mt-6 wrapper with no live region', () => {
    const { container } = render(<CopyLinkButton getUrl={() => 'http://localhost/'} />)
    const button = screen.getByRole('button', { name: 'Copy link' })
    expect(button.getAttribute('type')).toBe('button')
    expect(button.className).toContain('h-control-lg')
    expect(button.getAttribute('data-track')).toBe('Copy tool link')
    expect(button.parentElement?.className).toContain('mt-6')
    expect(container.querySelector('button > svg[aria-hidden="true"]')).not.toBeNull()
    expect(button.closest('[aria-live]')).toBeNull()
    expect(button.hasAttribute('aria-live')).toBe(false)
    expect(button.getAttribute('role')).not.toBe('status')
  })

  it('copies the URL getUrl builds at click time, not the address bar, and toasts success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard({ writeText })
    const getUrl = vi.fn(() => 'http://localhost/tools/x?target=2500000')
    render(<CopyLinkButton getUrl={getUrl} />)
    expect(getUrl).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith('Link copied'))
    expect(getUrl).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith('http://localhost/tools/x?target=2500000')
    expect(window.location.href).not.toContain('target=')
    expect(error).not.toHaveBeenCalled()
    expect(screen.getByRole('button').textContent).toBe('Copy link')
  })

  it.each([
    ['writeText rejects', { writeText: vi.fn().mockRejectedValue(new Error('denied')) }],
    ['the clipboard is missing', undefined],
  ])('toasts the failure when %s', async (_name, clipboard) => {
    stubClipboard(clipboard)
    render(<CopyLinkButton getUrl={() => 'http://localhost/'} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(FAILURE))
    expect(success).not.toHaveBeenCalled()
  })
})
