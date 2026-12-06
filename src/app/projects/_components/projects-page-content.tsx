'use client'

import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import { ProjectsExplorer, ProjectsExplorerView } from './projects-explorer'
import { ProjectStats } from '@/components/projects/project-stats'
import { ProjectCTASection } from '@/components/projects/project-cta-section'
import type { Project } from '@/types/project'
import { DecorativeBlob } from '@/components/ui/decorative-blob'

const PROJECTS_FILTER_REASON =
  "The project list's ?search= and ?category= come from the URL, which its static prerender cannot see."

interface ProjectsPageContentProps {
  initialProjects: Project[]
}

export function ProjectsPageContent({ initialProjects }: ProjectsPageContentProps) {
  const sortedProjects = (() => {
    if (!initialProjects) return []
    return [...initialProjects].sort((a: Project, b: Project) => {
      if (a.featured && !b.featured) return -1
      if (!a.featured && b.featured) return 1
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    })
  })()

  const categories = (() => {
    if (!initialProjects) return []
    const cats = new Set(initialProjects.map((p) => p.category).filter(Boolean))
    return Array.from(cats)
  })()

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="relative min-h-screen bg-background overflow-x-clip"
    >
      {/* Decorative background elements */}
      <DecorativeBlob position="top-right" />
      <DecorativeBlob position="bottom-left" />

      <div className="w-full relative z-10 px-6 lg:px-8 mx-auto max-w-7xl">
        {/* Hero Section */}
        <section className={SECTION_RHYTHM.top} data-rhythm="top">
          {/* Eyebrow */}
          <p className="text-center tracking-widest uppercase mb-6">Portfolio</p>

          {/* Main Heading */}
          <h1 className="text-center mb-6">
            Revenue Operations
            <br className="hidden sm:block" /> Case Studies
          </h1>

          {/* Subheading */}
          <p className="text-center max-w-2xl mx-auto mb-16">
            {sortedProjects.length} case studies in forecasting, attribution, partner programs,
            commissions and retention, each with the problem, the approach and the measured result.
          </p>

          {/* Stats Grid */}
          <ProjectStats totalProjects={sortedProjects.length} />
        </section>

        {/* Divider */}
        <div className="w-16 h-px bg-border mx-auto" />

        {/* Projects Section */}
        <section className={SECTION_RHYTHM.band} data-rhythm="band">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] md:gap-x-4">
            <div className="md:mb-12">
              <h2 className="mb-2">All Case Studies</h2>
              <p>Explore case studies in revenue operations and data analytics</p>
            </div>
            <TabStateBoundary
              fallback={
                <ProjectsExplorerView
                  projects={sortedProjects}
                  catalogSize={sortedProjects.length}
                  categories={categories}
                  search=""
                  category="all"
                  prerendered
                />
              }
              reason={PROJECTS_FILTER_REASON}
            >
              <ProjectsExplorer projects={sortedProjects} categories={categories} />
            </TabStateBoundary>
          </div>
        </section>

        {/* CTA Section */}
        <ProjectCTASection />
      </div>
    </main>
  )
}
