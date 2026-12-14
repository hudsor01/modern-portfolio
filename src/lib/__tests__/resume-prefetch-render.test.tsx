// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

const captured = vi.hoisted(() => [] as Array<Record<string, unknown>>)

vi.mock('next/link', () => ({
  default: (props: Record<string, unknown> & { children?: React.ReactNode }) => {
    captured.push(props)
    const { href, children, className } = props as {
      href: string
      children?: React.ReactNode
      className?: string
    }
    return (
      <a href={href} className={className}>
        {children}
      </a>
    )
  },
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/' }))
vi.mock('@/components/ui/number-ticker', () => ({
  NumberTicker: () => <span />,
}))

import { Navbar } from '@/components/layout/navbar'
import { Footer } from '@/components/layout/footer'
import { PersonalInfo } from '@/components/about/personal-info'
import HomePageContent from '@/components/layout/home-page-content'
import ResumeViewClient from '@/app/resume/view/resume-view-client'
import { FEATURED_PROJECTS } from '@/lib/__tests__/_shared/stat-guards'

const personalInfo = {
  name: 'Richard Hudson',
  title: 'Revenue Operations Professional',
  location: 'Dallas, TX',
  email: 'hudsor01@icloud.com',
  bio: 'First paragraph.\n\nSecond paragraph.',
}

beforeEach(() => {
  captured.length = 0
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
})

afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  vi.resetModules()
  await new Promise((resolve) => setTimeout(resolve, 0))
})

const resumeLinks = () => captured.filter((p) => p.href === '/resume')

const CASES: Array<[string, () => React.ReactElement, number]> = [
  ['Navbar', () => <Navbar />, 2],
  ['Footer', () => <Footer />, 1],
  ['PersonalInfo', () => <PersonalInfo personalInfo={personalInfo} />, 1],
  ['HomePageContent', () => <HomePageContent featuredProjects={FEATURED_PROJECTS} />, 4],
  ['ResumeViewClient', () => <ResumeViewClient />, 3],
]

describe('rendered /resume Links never prefetch (PERF-02)', () => {
  it.each(CASES)('%s', (_name, element, count) => {
    render(element())
    const links = resumeLinks()
    expect(links).toHaveLength(count)
    for (const props of links) expect(props.prefetch).toBe(false)
  })
})
