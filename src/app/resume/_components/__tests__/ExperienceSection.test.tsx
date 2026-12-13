import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { experience } from '../../data/constants'
import { ExperienceSection } from '../ExperienceSection'

function cards(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-slot="card"]'))
}

describe('ExperienceSection', () => {
  it('renders title, company, location and period inside one card per role', () => {
    const { container } = render(<ExperienceSection />)
    const all = cards(container)
    expect(all).toHaveLength(experience.length)
    all.forEach((card, i) => {
      const job = experience[i]!
      expect(card.querySelector('h3')?.textContent).toBe(job.title)
      expect(card.textContent).toContain(job.company)
      expect(card.textContent).toContain(job.location)
      expect(card.textContent).toContain(job.period)
    })
    for (const h3 of container.querySelectorAll('h3')) {
      expect(h3.closest('[data-slot="card"]')).not.toBeNull()
    }
  })

  it('renders the current role as a full card with bullets, tags and a Current pill', () => {
    const { container } = render(<ExperienceSection />)
    const card = cards(container).find((c) => c.textContent?.includes('HomeVestors'))!
    expect(card.className).toContain('p-8')
    expect(card.className).not.toContain('p-6')
    const pill = Array.from(card.querySelectorAll('span')).find(
      (s) => s.textContent?.trim() === 'Current'
    )!
    for (const c of [
      'rounded-full',
      'text-secondary',
      'bg-secondary/10',
      'text-xs',
      'font-semibold',
      'uppercase',
    ]) {
      expect(pill.className).toContain(c)
    }
    expect(card.querySelectorAll('ul.list-disc')).toHaveLength(1)
    expect(Array.from(card.querySelectorAll('ul > li')).map((li) => li.textContent)).toEqual([
      'Built an operator score that ranks franchises on the past rolling 12 months of advertising-lead outcomes (appointments set and attended, offers, contracts and closings) using weighted averages, sorting them into Elite, Strong, Average, Underperforming and At Risk tiers',
      'Built an engagement score from months advertised in the past six, attendance at conventions, all-call webinars, sales training and Ad Council meetings, and active work in the marketplace',
      'Build and maintain operational reporting and scorecards across franchise markets, tracking speed to lead, contact rate, follow-up consistency and lead-to-appointment conversion',
      'Analyze CRM activity, outreach behavior and lead flow to find breakdowns in lead handling and reduce wasted marketing spend, delivering weekly recommendations to Development Agents, Ad Councils and internal leadership',
    ])
    expect(Array.from(card.querySelectorAll('span.rounded-md')).map((t) => t.textContent)).toEqual([
      'Salesforce',
      'Power BI',
      'SQL',
      'Excel',
    ])
  })

  it('shows the Current pill exactly for roles flagged current', () => {
    const { container } = render(<ExperienceSection />)
    const pills = (card: HTMLElement) =>
      Array.from(card.querySelectorAll('span')).filter((s) => s.textContent?.trim() === 'Current')
    cards(container).forEach((card, i) => {
      expect(pills(card), experience[i]!.company).toHaveLength(experience[i]!.current ? 1 : 0)
    })
    expect(experience.filter((j) => j.current)).toHaveLength(1)
    // Every finished role carries a closing date, so none can be mistaken for current.
    for (const job of experience.filter((j) => !j.current)) {
      expect(job.period).not.toMatch(/present/i)
    }
    for (const job of experience.filter((j) => j.current)) {
      expect(job.period).toMatch(/present/i)
    }
  })

  it('renders full roles with a bullet list and semibold tags', () => {
    const { container } = render(<ExperienceSection />)
    const card = cards(container).find((c) => c.textContent?.includes('Thryv'))!
    const ul = card.querySelector('ul.list-disc')!
    expect(ul.querySelectorAll('li')).toHaveLength(experience[1]!.description.length)
    expect(container.textContent).not.toContain('•')
    const tag = card.querySelector('span.rounded-md')!
    expect(tag.className).toContain('text-xs')
    expect(tag.className).toContain('font-semibold')
    expect(tag.className).not.toContain('font-medium')
  })

  it('uses a p company, aria-hidden icons and space-y-8', () => {
    const { container } = render(<ExperienceSection />)
    expect(container.querySelector('h4')).toBeNull()
    const card = cards(container)[1]!
    expect(card.querySelector('p.font-semibold.text-foreground')).not.toBeNull()
    const svgs = card.querySelectorAll('svg[aria-hidden="true"]')
    expect(svgs.length).toBe(2)
    expect(container.querySelector('.space-y-8')).not.toBeNull()
  })
})
