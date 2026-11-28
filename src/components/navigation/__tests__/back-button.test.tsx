// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { BackButton } from '../back-button'

describe('BackButton', () => {
  beforeEach(() => {
    cleanup()
  })

  it('renders with default label "Back"', () => {
    render(<BackButton href="/foo" />)
    expect(screen.getByText('Back')).toBeTruthy()
  })

  it('forwards href to the underlying anchor', () => {
    render(<BackButton href="/projects" label="Back to Projects" />)
    const link = screen.getByRole('link', { name: /navigate back: back to projects/i })
    expect(link.getAttribute('href')).toBe('/projects')
  })

  it('shows the ArrowLeft icon by default', () => {
    const { container } = render(<BackButton href="/foo" />)
    // lucide icons render as <svg>
    expect(container.querySelector('svg')).toBeTruthy()
  })

  it('hides the icon when showIcon=false', () => {
    const { container } = render(<BackButton href="/foo" showIcon={false} />)
    expect(container.querySelector('svg')).toBeNull()
  })

  it('builds an aria-label of "Navigate back: <label>"', () => {
    render(<BackButton href="/foo" label="Home" />)
    const link = screen.getByRole('link', { name: 'Navigate back: Home' })
    expect(link.getAttribute('aria-label')).toBe('Navigate back: Home')
  })

  it('forwards a custom className', () => {
    const { container } = render(<BackButton href="/foo" className="my-back" />)
    const back = container.querySelector('[data-testid="back-button"]')
    expect(back?.className).toContain('my-back')
  })

  it('exposes data-testid="back-button"', () => {
    render(<BackButton href="/foo" />)
    expect(screen.getByTestId('back-button')).toBeTruthy()
  })

  it('is a plain link: no button role, no disabled attribute', () => {
    render(<BackButton href="/foo" />)
    const link = screen.getByTestId('back-button')
    expect(link.tagName).toBe('A')
    expect(link.hasAttribute('role')).toBe(false)
    expect(link.hasAttribute('disabled')).toBe(false)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('Enter dispatches no scripted click (the browser activates the link once)', () => {
    render(<BackButton href="/foo" />)
    const link = screen.getByTestId('back-button')
    let clicks = 0
    link.addEventListener('click', (event) => {
      clicks += 1
      event.preventDefault()
    })
    fireEvent.keyDown(link, { key: 'Enter' })
    expect(clicks).toBe(0)
  })
})
