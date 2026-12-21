// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { CertificationsSection } from '../certifications-section'

const fixture = [
  {
    name: 'Salesloft Admin Certification',
    issuer: 'Salesloft',
    badge: '🏆',
    description: 'Validates expertise in admin configuration.',
    skills: ['Salesloft', 'Workflow', 'Cadences'],
  },
  {
    name: 'HubSpot RevOps',
    issuer: 'HubSpot',
    badge: '/images/hubspot-badge.svg',
    description: 'RevOps fundamentals and HubSpot CRM.',
    skills: ['HubSpot', 'CRM', 'Reporting'],
  },
]

describe('CertificationsSection', () => {
  beforeEach(() => {
    cleanup()
  })

  it('renders the section heading + subheading', () => {
    render(<CertificationsSection certifications={fixture} />)
    expect(screen.getByText('Certifications & Recognition')).toBeTruthy()
    expect(screen.getByText(/professional certifications validating expertise/i)).toBeTruthy()
  })

  it('renders each certification name + issuer', () => {
    render(<CertificationsSection certifications={fixture} />)
    expect(screen.getByText('Salesloft Admin Certification')).toBeTruthy()
    expect(screen.getByText('HubSpot RevOps')).toBeTruthy()
    // Issuer + skill string-equal "Salesloft" / "HubSpot" — getAllByText accepts duplicates.
    expect(screen.getAllByText('Salesloft').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('HubSpot').length).toBeGreaterThanOrEqual(1)
  })

  it('renders descriptions and skill badges', () => {
    render(<CertificationsSection certifications={fixture} />)
    expect(screen.getByText(/validates expertise in admin configuration/i)).toBeTruthy()
    // Skills appear as badges
    expect(screen.getByText('Cadences')).toBeTruthy()
    expect(screen.getByText('Reporting')).toBeTruthy()
  })

  it('renders an emoji badge as a span when badge does not start with "/"', () => {
    const { container } = render(<CertificationsSection certifications={fixture} />)
    expect(container.textContent).toContain('🏆')
  })

  it('keeps every certification title at leading-none after text-lg (tailwind-merge 3.7.2+ drops the CardTitle base one)', () => {
    const { container } = render(<CertificationsSection certifications={fixture} />)
    const titles = container.querySelectorAll('[data-slot="card-title"]')
    expect(titles.length).toBe(fixture.length)
    for (const title of titles) {
      expect(title.className).toMatch(/\btext-lg\b.*\bleading-none\b/)
    }
  })

  it('forwards a custom className to the section root', () => {
    const { container } = render(
      <CertificationsSection certifications={fixture} className="my-certs" />
    )
    expect((container.firstChild as HTMLElement).className).toContain('my-certs')
  })

  it('renders nothing in the grid when given empty certifications array', () => {
    const { container } = render(<CertificationsSection certifications={[]} />)
    const grid = container.querySelector('.grid')
    expect(grid?.children.length).toBe(0)
  })
})
