// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { expectSinglePreviewImage } from '@/lib/__tests__/_shared/project-preview-assert'
import { STRETCHED_CARD } from '@/components/ui/card-link'
import { ProjectCard } from '../project-card'
import type { Project } from '@/types/project'

const baseProject: Project = {
  id: 'p1',
  slug: 'foo-project',
  title: 'Foo Project',
  description: 'A short description.',
  image: '/images/foo.jpg',
  client: 'Partner channel · 47 partners',
  category: 'RevOps',
  tags: ['Salesforce', 'HubSpot', 'Python', 'SQL'],
  featured: false,
  results: [
    { metric: 'Forecast Accuracy', before: '82%', after: '94%', improvement: '15%' },
    { metric: 'Partner Satisfaction', before: '', after: '', improvement: '18%' },
  ],
  displayMetrics: [
    { label: 'Revenue', value: '$4.8M', iconName: 'trending-up' },
    { label: 'Growth', value: '432%', iconName: 'bar-chart' },
  ],
} as unknown as Project

describe('ProjectCard', () => {
  beforeEach(() => {
    cleanup()
  })

  it('renders the project title and description', () => {
    render(<ProjectCard project={baseProject} />)
    expect(screen.getByRole('heading', { name: 'Foo Project' })).toBeTruthy()
    expect(screen.getByText('A short description.')).toBeTruthy()
  })

  it('renders the article as the interactive lifted Card', () => {
    const { container } = render(<ProjectCard project={baseProject} />)
    const card = container.querySelector('article[data-slot="card"]')
    expect(card).toBeTruthy()
    for (const c of ['rounded-card', 'hover-lift', 'hover:border-primary/40', 'hover:shadow-md']) {
      expect(card?.classList.contains(c)).toBe(true)
    }
  })

  it('links to /projects/<slug>', () => {
    render(<ProjectCard project={baseProject} />)
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('/projects/foo-project')
  })

  it('falls back to /projects/<id> when slug is missing', () => {
    const noSlug = { ...baseProject, slug: undefined } as unknown as Project
    render(<ProjectCard project={noSlug} />)
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('/projects/p1')
  })

  it('renders the Featured badge when project.featured=true', () => {
    render(<ProjectCard project={{ ...baseProject, featured: true }} />)
    expect(screen.getByText('Featured')).toBeTruthy()
  })

  it('Featured badge uses white text on the copper fill', () => {
    render(<ProjectCard project={{ ...baseProject, featured: true }} />)
    const badge = screen.getByText('Featured')
    expect(badge.className).toContain('bg-accent')
    expect(badge.className).toContain('text-white')
    expect(badge.className).not.toContain('text-accent-foreground')
  })

  it('does NOT render the Featured badge when project.featured=false', () => {
    render(<ProjectCard project={{ ...baseProject, featured: false }} />)
    expect(screen.queryByText('Featured')).toBeNull()
  })

  it('renders the category label using project.client', () => {
    render(<ProjectCard project={baseProject} />)
    expect(screen.getByText('Partner channel · 47 partners')).toBeTruthy()
  })

  it('renders metric value/label pairs', () => {
    render(<ProjectCard project={baseProject} />)
    expect(screen.getByText('$4.8M')).toBeTruthy()
    expect(screen.getByText('Revenue')).toBeTruthy()
    expect(screen.getByText('432%')).toBeTruthy()
    expect(screen.getByText('Growth')).toBeTruthy()
  })

  it('renders up to 4 tag chips and a +N indicator for the rest', () => {
    const lots = {
      ...baseProject,
      tags: ['A', 'B', 'C', 'D', 'E', 'F'],
    } as unknown as Project
    render(<ProjectCard project={lots} />)
    expect(screen.getByText('A')).toBeTruthy()
    expect(screen.getByText('B')).toBeTruthy()
    expect(screen.getByText('C')).toBeTruthy()
    expect(screen.getByText('D')).toBeTruthy()
    // 6 - 4 = 2 hidden
    expect(screen.getByText('+2')).toBeTruthy()
  })

  it('does not render the +N indicator when there are 4 or fewer tags', () => {
    render(<ProjectCard project={baseProject} />)
    expect(screen.queryByText(/^\+\d+$/)).toBeNull()
  })

  it('renders a results chart preview and no img', () => {
    const { container } = render(<ProjectCard project={baseProject} />)
    expectSinglePreviewImage(container, /^Results chart\./)
  })

  it('names the link by its own title text and describes it with the preview label', () => {
    const { container } = render(<ProjectCard project={baseProject} />)
    const link = screen.getByRole('link', { name: baseProject.title })
    const title = container.querySelector('h3') as HTMLElement
    const preview = container.querySelector('[role="img"]') as HTMLElement
    expect(container.querySelectorAll('a')).toHaveLength(1)
    expect(link.hasAttribute('data-card-link')).toBe(true)
    expect(link.parentElement).toBe(title)
    expect(link.textContent).toBe(title.textContent)
    expect(link.getAttribute('data-track')).toBe('Project Click')
    expect(link.getAttribute('aria-labelledby')).toBeNull()
    expect(link.getAttribute('aria-label')).toBeNull()
    expect(title.id).toBe('')
    expect(preview.id).not.toBe('')
    expect(link.getAttribute('aria-describedby')).toBe(preview.id)
  })

  it('stretches the link over the card: the article carries the stretched-card tokens, no link wraps it', () => {
    const { container } = render(<ProjectCard project={baseProject} />)
    const card = container.querySelector('article[data-slot="card"]') as HTMLElement
    for (const c of STRETCHED_CARD.split(/\s+/)) expect(card.classList.contains(c)).toBe(true)
    for (const c of ['flex', 'h-full', 'flex-col', 'overflow-hidden'])
      expect(card.classList.contains(c)).toBe(true)
    expect(card.closest('a')).toBeNull()
  })

  it('gives every card its own preview id and no heading id', () => {
    const { container } = render(
      <>
        <ProjectCard project={baseProject} />
        <ProjectCard project={{ ...baseProject, slug: 'other', id: 'other' }} />
      </>
    )
    const heads = [...container.querySelectorAll('h3')]
    expect(heads.every((h) => h.id === '')).toBe(true)
    const ids = [...container.querySelectorAll('[role="img"]')].map((e) => e.id)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
  })

  it('does not describe the link when the preview is empty', () => {
    const p = { ...baseProject, results: null, displayMetrics: null } as unknown as Project
    render(<ProjectCard project={p} />)
    expect(
      screen.getByRole('link', { name: baseProject.title }).getAttribute('aria-describedby')
    ).toBeNull()
  })

  it('lets clicks pass through the Featured badge to the overlay', () => {
    const { container } = render(<ProjectCard project={{ ...baseProject, featured: true }} />)
    const badge = container.querySelector('[data-slot="featured-badge"]')
    expect(badge?.classList.contains('pointer-events-none')).toBe(true)
    expect(badge?.className).toContain('top-3 left-3 z-10')
  })

  it('falls back to key metrics when only numeric displayMetrics exist', () => {
    const p = { ...baseProject, results: null } as unknown as Project
    const { container } = render(<ProjectCard project={p} />)
    expectSinglePreviewImage(container, /^Key metrics\./)
  })

  it('does not repeat the key metrics below a key-metrics preview', () => {
    const p = { ...baseProject, results: [] } as unknown as Project
    const { container } = render(<ProjectCard project={p} />)
    // Each figure appears once: in the preview tiles, not again in a metrics row.
    expect(screen.getAllByText('$4.8M')).toHaveLength(1)
    expect(screen.getAllByText('432%')).toHaveLength(1)
    expect(container.querySelector('[data-slot="metrics-row"]')).toBeNull()
  })

  it('keeps the metrics row beside a results-chart preview', () => {
    const { container } = render(<ProjectCard project={baseProject} />)
    expect(container.querySelector('[data-slot="metrics-row"]')).not.toBeNull()
  })

  it('pins the tags to the card bottom whether or not a metrics row is shown (A-2)', () => {
    const { container } = render(<ProjectCard project={baseProject} />)
    expect(container.querySelector('article')?.className).toContain('flex-col')
    const content = container.querySelector('article > div:last-child')
    expect(content?.className).toContain('flex-1')
  })

  it('keeps stable geometry hooks', () => {
    const { container } = render(<ProjectCard project={{ ...baseProject, featured: true }} />)
    const media = container.querySelector('[data-slot="project-media"]')
    expect(media?.className).toContain('relative aspect-16/10 overflow-hidden bg-muted')
    const badge = container.querySelector('[data-slot="featured-badge"]')
    expect(badge?.className).toContain('top-3 left-3')
    expect(badge?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    const chip = container.querySelector('[data-slot="client-chip"]')
    expect(chip?.className).toContain('max-w-full')
  })

  it('metric values use sans tabular type', () => {
    render(<ProjectCard project={baseProject} />)
    const cls = screen.getByText('$4.8M').className
    expect(cls).toContain('font-sans text-base font-semibold tabular-nums')
    expect(cls).not.toContain('font-mono')
  })

  describe('entrance animation', () => {
    const wrapper = () => document.querySelector('article')?.parentElement

    it('fades in with a staggered delay by default', () => {
      render(<ProjectCard project={baseProject} index={3} />)
      expect(wrapper()?.classList.contains('animate-fade-in-up')).toBe(true)
      expect(wrapper()?.style.animationDelay).toBe('240ms')
    })

    it('animate={true} matches the default', () => {
      render(<ProjectCard project={baseProject} index={3} animate />)
      expect(wrapper()?.classList.contains('animate-fade-in-up')).toBe(true)
      expect(wrapper()?.style.animationDelay).toBe('240ms')
    })

    it('animate={false} keeps the wrapper but drops the fade and delay', () => {
      render(<ProjectCard project={baseProject} index={3} animate={false} />)
      const el = wrapper()
      expect(el).toBeTruthy()
      expect(el?.className).not.toContain('animate-')
      expect(el?.hasAttribute('style')).toBe(false)
    })

    it('renders the same card markup with and without the fade', () => {
      // useId makes the preview ids differ per render; normalise them.
      const markup = (el: HTMLElement) =>
        el.querySelector('article')?.outerHTML.replace(/_r_[a-z0-9]+_/g, 'ID')
      const on = render(<ProjectCard project={baseProject} animate />)
      const cardOn = markup(on.container)
      on.unmount()
      const off = render(<ProjectCard project={baseProject} animate={false} />)
      expect(markup(off.container)).toBe(cardOn)
    })
  })
})
