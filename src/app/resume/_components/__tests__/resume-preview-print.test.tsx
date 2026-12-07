// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/components/layout/navbar', () => ({ Navbar: () => null }))
vi.mock('../pdf-viewer', () => ({ PdfViewer: () => null }))

import ResumePageContent from '../resume-page-content'
import { RESUME_PDF_PREVIEW_ID } from '../HeroHeader'

function contentWrapper(container: HTMLElement): HTMLElement {
  const about = [...container.querySelectorAll('h2')].find((h) => h.textContent?.trim() === 'About')
  const wrapper = about?.closest('section')?.parentElement
  if (!wrapper) throw new Error('résumé content wrapper not found')
  return wrapper
}

describe('résumé PDF preview and print', () => {
  it('renders the résumé without a preview by default', () => {
    const { container } = render(<ResumePageContent />)
    const classes = contentWrapper(container).classList
    expect(classes.contains('hidden')).toBe(false)
    expect(classes.contains('print:block')).toBe(false)
    expect(container.querySelector('[data-resume-preview]')).toBeNull()
  })

  it('keeps the résumé printable while the preview is open', () => {
    const { container } = render(<ResumePageContent />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview PDF' }))

    const classes = contentWrapper(container).classList
    expect(classes.contains('hidden')).toBe(true)
    expect(classes.contains('print:block')).toBe(true)
    const preview = container.querySelector('[data-resume-preview]')
    expect(preview?.classList.contains('print:hidden')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Hide preview' }))
    expect(contentWrapper(container).classList.contains('hidden')).toBe(false)
    expect(container.querySelector('[data-resume-preview]')).toBeNull()
  })

  it('keeps an empty controlled region outside the rhythm container while closed (HDR-02)', () => {
    const { container } = render(<ResumePageContent />)
    const region = container.querySelector(`#${RESUME_PDF_PREVIEW_ID}`)
    expect(region).not.toBeNull()
    expect(region?.childElementCount).toBe(0)
    expect(region?.classList.contains('empty:hidden')).toBe(true)
    const group = region?.parentElement
    expect(group?.className).toBe('')
    expect(group?.firstElementChild).toBe(contentWrapper(container))
    expect(group?.parentElement?.getAttribute('data-rhythm')).toBe('top')
  })

  it('puts the preview inside the region and empties it again on hide (HDR-02)', () => {
    const { container } = render(<ResumePageContent />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview PDF' }))
    const region = container.querySelector(`#${RESUME_PDF_PREVIEW_ID}`)
    expect(region?.querySelector('[data-resume-preview]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hide preview' }))
    expect(container.querySelector(`#${RESUME_PDF_PREVIEW_ID}`)?.childElementCount).toBe(0)
  })
})
