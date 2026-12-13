import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HeroHeader, RESUME_PDF_PREVIEW_ID } from '../HeroHeader'

vi.mock('@/components/ui/availability-badge', () => ({ AvailabilityBadge: () => null }))

const base = {
  showPdf: false,
  isDownloading: false,
  onDownloadResume: vi.fn(),
  onToggleView: vi.fn(),
}

describe('HeroHeader', () => {
  afterEach(cleanup)

  it('renders Download PDF as the primary filled button outside any box', () => {
    const { container } = render(<HeroHeader {...base} />)
    const btn = screen.getByRole('button', { name: 'Download PDF' })
    expect(btn.className).toContain('bg-primary')
    expect(btn.className).toContain('text-primary-foreground')
    expect(btn.closest('.bg-muted\\/50')).toBeNull()
    expect(btn.closest('.bg-card')).toBeNull()
    expect(container.innerHTML).not.toContain('hover:scale-105')
    expect(container.innerHTML).not.toContain('border-dashed')
  })

  it('disables the download button while downloading', () => {
    render(<HeroHeader {...base} isDownloading />)
    const btn = screen.getByRole('button', { name: 'Downloading...' })
    expect((btn as HTMLButtonElement).disabled).toBe(true)
  })

  it('renders Preview PDF as a disclosure (HDR-02, D-04, D-05)', () => {
    const { rerender } = render(<HeroHeader {...base} />)
    const btn = screen.getByRole('button', { name: 'Preview PDF' })
    expect(btn.className).toContain('bg-background')
    expect(btn.className).toContain('aria-expanded:bg-primary')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.getAttribute('aria-controls')).toBe(RESUME_PDF_PREVIEW_ID)
    expect(btn.hasAttribute('aria-pressed')).toBe(false)
    expect(btn.hasAttribute('aria-label')).toBe(false)
    rerender(<HeroHeader {...base} showPdf />)
    // The visible label is the accessible name and changes with state (WCAG 2.5.3).
    expect(screen.queryByRole('button', { name: 'Preview PDF' })).toBeNull()
    const open = screen.getByRole('button', { name: 'Hide preview' })
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(open.hasAttribute('aria-pressed')).toBe(false)
  })

  it("links Let's Connect to /contact", () => {
    render(<HeroHeader {...base} />)
    expect(screen.getByRole('link', { name: "Let's Connect" }).getAttribute('href')).toBe(
      '/contact'
    )
  })

  it('keeps social links hardened with 44px targets', () => {
    render(<HeroHeader {...base} />)
    for (const label of ['Email', 'LinkedIn', 'GitHub']) {
      const a = screen.getByLabelText(label)
      expect(a.className).toContain('min-w-[44px]')
      expect(a.className).toContain('min-h-[44px]')
      if (label !== 'Email') {
        expect(a.getAttribute('target')).toBe('_blank')
        expect(a.getAttribute('rel')).toBe('noopener noreferrer')
      }
    }
  })

  it('points social links at the contact details', () => {
    render(<HeroHeader {...base} />)
    const href = (label: string) => screen.getByLabelText(label).getAttribute('href')
    expect(href('Email')).toBe('mailto:hudsor01@icloud.com')
    expect(href('LinkedIn')).toBe('https://www.linkedin.com/in/hudsor01')
    expect(href('GitHub')).toBe('https://github.com/hudsor01')
  })

  it('has no Website link and no site URL literal', () => {
    const source = readFileSync(join(__dirname, '..', 'HeroHeader.tsx'), 'utf8')
    expect(source).not.toContain('SITE_ORIGIN')
    expect(source).not.toContain('Globe')
    expect(source).not.toContain('richardwhudsonjr.com')
    const { container } = render(<HeroHeader {...base} />)
    expect(screen.queryByLabelText('Website')).toBeNull()
    const row = container.querySelector('div.justify-center.gap-2.pt-6')!
    expect(row.querySelectorAll('a')).toHaveLength(3)
  })
})
