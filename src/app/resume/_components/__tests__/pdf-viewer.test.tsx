// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RESUME_PDF_DOWNLOAD_NAME, RESUME_PDF_PATH } from '@/lib/resume-pdf'
import { PdfViewer } from '../pdf-viewer'

/** `matches`: the viewport is below md or the pointer is coarse (the phone panel's condition). */
function stubMatchMedia(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(min-width: 48rem)' ? !matches : matches,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
}

function getObject(container: HTMLElement) {
  return container.querySelector('object[type="application/pdf"]') as HTMLObjectElement
}

// jsdom 31.1 added a real window.matchMedia (1024x768, fine pointer). Every case states its own
// answer: desktop here, the phone panel and a missing matchMedia in their own cases.
beforeEach(() => {
  stubMatchMedia(false)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLObjectElement.prototype, 'contentDocument')
})

describe('PdfViewer', () => {
  it('renders a visible object with an overlay and busy wrapper from the first render', () => {
    const { container } = render(<PdfViewer location="resume-view" />)
    const object = getObject(container)
    expect(object.getAttribute('data')).toBe(RESUME_PDF_PATH)
    expect(object.getAttribute('aria-label')).toBe('Richard Hudson Resume')
    expect(object.classList.contains('block')).toBe(true)
    expect(object.classList.contains('w-full')).toBe(true)
    expect(object.classList.contains('bg-white')).toBe(true)
    expect([...object.classList].some((t) => /^(border|rounded)/.test(t))).toBe(false)
    expect(object.style.display).toBe('')
    expect(object.hasAttribute('hidden')).toBe(false)
    const overlay = container.querySelector('[data-pdf-overlay]')
    expect(overlay?.getAttribute('role')).toBe('status')
    expect(overlay?.textContent).toBe('Loading PDF…')
    expect(overlay?.parentElement?.getAttribute('aria-busy')).toBe('true')
  })

  it('clears the overlay on load and keeps the object', () => {
    const { container } = render(<PdfViewer location="resume-view" />)
    fireEvent.load(getObject(container))
    expect(container.querySelector('[data-pdf-overlay]')).toBeNull()
    expect(getObject(container)).not.toBeNull()
    expect(getObject(container).parentElement?.getAttribute('aria-busy')).toBe('false')
  })

  it('clears the overlay after 4 s and never hides the object', () => {
    vi.useFakeTimers()
    const { container } = render(<PdfViewer location="resume-view" />)
    act(() => {
      vi.advanceTimersByTime(3999)
    })
    expect(container.querySelector('[data-pdf-overlay]')).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(container.querySelector('[data-pdf-overlay]')).toBeNull()
    expect(getObject(container).style.display).toBe('')
  })

  it('clears the overlay at mount when the object already has a document', () => {
    Object.defineProperty(HTMLObjectElement.prototype, 'contentDocument', {
      configurable: true,
      get: () => document,
    })
    const { container } = render(<PdfViewer location="resume-view" />)
    expect(container.querySelector('[data-pdf-overlay]')).toBeNull()
    expect(getObject(container)).not.toBeNull()
  })

  it.each([
    ['resume-view', 'resume-view-fallback'],
    ['resume-preview', 'resume-preview-fallback'],
  ] as const)('swaps to the error panel on object error (%s)', (location, trackLocation) => {
    const { container } = render(<PdfViewer location={location} />)
    fireEvent.error(getObject(container))
    expect(getObject(container)).toBeNull()
    const heading = screen.getByRole('heading', { level: 2 })
    expect(heading.textContent).toBe('PDF preview unavailable')
    expect(heading.className).toBe('look-h3')
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
    expect(
      screen.getByText(
        "Your browser couldn't display the résumé here. Open it in a new tab or download it instead."
      )
    ).not.toBeNull()
    const open = screen.getByRole('link', { name: 'Open in New Tab' })
    expect(open.getAttribute('href')).toBe(RESUME_PDF_PATH)
    expect(open.getAttribute('target')).toBe('_blank')
    expect(open.getAttribute('rel')).toBe('noopener noreferrer')
    expect(open.getAttribute('data-track')).toBe('Resume Open')
    expect(open.getAttribute('data-track-location')).toBe(trackLocation)
    expect(open.getAttribute('data-track-target')).toBe(RESUME_PDF_PATH)
    const download = screen.getByRole('link', { name: 'Download PDF' })
    expect(download.getAttribute('download')).toBe(RESUME_PDF_DOWNLOAD_NAME)
    expect(download.getAttribute('data-track')).toBe('Resume Download')
    expect(download.getAttribute('data-track-location')).toBe(trackLocation)
    expect(download.getAttribute('data-track-target')).toBe(RESUME_PDF_PATH)
  })

  it('shows the error panel when the error fires after the timeout', () => {
    vi.useFakeTimers()
    const { container } = render(<PdfViewer location="resume-view" />)
    act(() => {
      vi.advanceTimersByTime(4000)
    })
    fireEvent.error(getObject(container))
    expect(getObject(container)).toBeNull()
    expect(screen.getByText('PDF preview unavailable')).not.toBeNull()
  })

  it('shows the phone panel instead of an object on small or coarse screens', () => {
    stubMatchMedia(true)
    const { container } = render(<PdfViewer location="resume-view" />)
    expect(getObject(container)).toBeNull()
    const heading = screen.getByRole('heading', { level: 2 })
    expect(heading.textContent).toBe('View the résumé PDF')
    expect(heading.className).toBe('look-h3')
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
    expect(
      screen.getByText(
        "Inline PDF preview isn't supported on most phones. Open it in a new tab or download a copy."
      )
    ).not.toBeNull()
    for (const name of ['Open in New Tab', 'Download PDF']) {
      expect(screen.getByRole('link', { name }).getAttribute('data-track-location')).toBe(
        'resume-mobile-fallback'
      )
    }
  })

  it('keeps the object on desktop when matchMedia does not match', () => {
    stubMatchMedia(false)
    const { container } = render(<PdfViewer location="resume-view" />)
    expect(getObject(container)).not.toBeNull()
  })

  it('keeps the object when matchMedia is missing', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(typeof window.matchMedia).toBe('undefined')
    const { container } = render(<PdfViewer location="resume-view" />)
    expect(getObject(container)).not.toBeNull()
    expect(screen.queryByText('View the résumé PDF')).toBeNull()
  })

  it('sizes the object per location', () => {
    const view = render(<PdfViewer location="resume-view" />)
    expect(getObject(view.container).classList.contains('h-[800px]')).toBe(true)
    view.unmount()
    const preview = render(<PdfViewer location="resume-preview" />)
    expect(getObject(preview.container).classList.contains('h-[85vh]')).toBe(true)
  })

  it('server render includes the object, overlay and noscript style; client leaves the overlay visible', () => {
    const html = renderToString(<PdfViewer location="resume-view" />)
    expect(html).toContain('<object')
    expect(html).toContain('data-pdf-overlay')
    expect(html).toContain('<noscript><style>[data-pdf-overlay]{display:none}</style></noscript>')
    const { container } = render(<PdfViewer location="resume-view" />)
    const overlay = container.querySelector('[data-pdf-overlay]') as HTMLElement
    expect(getComputedStyle(overlay).display).not.toBe('none')
  })

  it('renders the inline fallback link inside the object', () => {
    const { container } = render(<PdfViewer location="resume-view" />)
    const object = getObject(container)
    expect(object.textContent).toContain("Your browser can't display PDFs inline.")
    const link = object.querySelector('a') as HTMLAnchorElement
    expect(link.textContent).toBe('Open PDF in new tab')
    expect(link.classList.contains('text-link')).toBe(true)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })
})
