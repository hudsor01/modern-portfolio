// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import {
  expectBeforeAfterLegend,
  expectSinglePreviewImage,
} from '@/lib/__tests__/_shared/project-preview-assert'
import type { Project } from '@/types/project'

vi.mock('@/components/layout/navbar', () => ({ Navbar: () => null }))

import ProjectDetailClientBoundary from '../project-detail-client-boundary'

const project = {
  id: 'p1',
  slug: 'foo',
  title: 'Foo Project',
  description: 'Desc.',
  image: '',
  category: 'RevOps',
  client: 'Revenue reporting · 5 systems',
  tags: ['SQL'],
  featured: true,
  displayMetrics: null,
  results: [
    { metric: 'Forecast Accuracy', before: '82%', after: '94%', improvement: '15%' },
    { metric: 'Partner Satisfaction', before: '', after: '', improvement: '18%' },
  ],
} as unknown as Project

describe('ProjectDetailClientBoundary', () => {
  beforeEach(() => cleanup())

  it('renders the hero preview and caption legend, no img', () => {
    const { container } = render(
      <ProjectDetailClientBoundary slug="foo" initialProject={project} />
    )
    expectSinglePreviewImage(container, /^Results chart\./)
    expectBeforeAfterLegend(container)
  })

  it('labels the descriptor Context, not Client', () => {
    render(<ProjectDetailClientBoundary slug="foo" initialProject={project} />)
    expect(screen.getByText('Context:')).toBeTruthy()
    expect(screen.getByText(/Revenue reporting · 5 systems/)).toBeTruthy()
    expect(screen.queryByText('Client:')).toBeNull()
  })

  it('prints paired and improvement-only results', () => {
    render(<ProjectDetailClientBoundary slug="foo" initialProject={project} />)
    expect(screen.getByText('Forecast Accuracy: 82% → 94% (15%)')).toBeTruthy()
    expect(screen.getByText('Partner Satisfaction: 18%')).toBeTruthy()
  })

  it('hides the Featured badge when not featured', () => {
    render(
      <ProjectDetailClientBoundary
        slug="foo"
        initialProject={{ ...project, featured: false } as Project}
      />
    )
    expect(screen.queryByText('Featured')).toBeNull()
  })
})
