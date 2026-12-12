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

  it('renders a 44px outline button in an mt-6 wrapper with no live region', () => {
    const { container } = render(<CopyLinkButton />)
    const button = screen.getByRole('button', { name: 'Copy link' })
    expect(button.getAttribute('type')).toBe('button')
    expect(button.className).toContain('h-(--hit-target)')
    expect(button.className).not.toContain('h-control-sm')
    expect(button.getAttribute('data-track')).toBe('Copy tool link')
    expect(button.parentElement?.className).toContain('mt-6')
    expect(container.querySelector('button > svg[aria-hidden="true"]')).not.toBeNull()
    expect(button.closest('[aria-live]')).toBeNull()
    expect(button.hasAttribute('aria-live')).toBe(false)
    expect(button.getAttribute('role')).not.toBe('status')
  })

  it('copies the URL as it is at click time and toasts success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard({ writeText })
    render(<CopyLinkButton />)
    window.history.replaceState(null, '', '/tools/x?target=2500000')
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith('Link copied'))
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(window.location.href)
    expect(window.location.href).toContain('target=2500000')
    expect(error).not.toHaveBeenCalled()
    expect(screen.getByRole('button').textContent).toBe('Copy link')
  })

  it('toasts the failure when writeText rejects', async () => {
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) })
    render(<CopyLinkButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(FAILURE))
    expect(success).not.toHaveBeenCalled()
  })

  it('toasts the failure when the clipboard is missing', async () => {
    stubClipboard(undefined)
    render(<CopyLinkButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(FAILURE))
    expect(success).not.toHaveBeenCalled()
  })
})
