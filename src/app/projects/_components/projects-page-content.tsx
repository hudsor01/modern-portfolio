'use client'

import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { useState, useEffect } from 'react'
import { useQueryState } from 'nuqs'
import { ProjectCard } from '@/components/projects/project-card'
import { ProjectStats } from '@/components/projects/project-stats'
import { ProjectCTASection } from '@/components/projects/project-cta-section'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { BarChart3, Search } from 'lucide-react'
import type { Project } from '@/types/project'
import { DecorativeBlob } from '@/components/ui/decorative-blob'

interface ProjectsPageContentProps {
  initialProjects: Project[]
}

export function ProjectsPageContent({ initialProjects }: ProjectsPageContentProps) {
  // Hydration safety - only render interactive elements after mount
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  // URL state management with nuqs - URL is the source of truth
  const [search, setSearch] = useQueryState('search', { defaultValue: '' })
  const [category, setCategory] = useQueryState('category', { defaultValue: 'all' })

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

  const filteredProjects = (() => {
    let filtered = sortedProjects
    if (search) {
      const lowerSearch = search.toLowerCase()
      filtered = filtered.filter(
        (p) =>
          p.title.toLowerCase().includes(lowerSearch) ||
          p.description.toLowerCase().includes(lowerSearch) ||
          (p.tags || []).some((tag: string) => tag.toLowerCase().includes(lowerSearch))
      )
    }
    if (category && category !== 'all') {
      filtered = filtered.filter((p) => p.category === category)
    }
    return filtered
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
          <p className="text-center tracking-widest uppercase mb-6 animate-fade-in-up">Portfolio</p>

          {/* Main Heading */}
          <h1 className="text-center mb-6 animate-fade-in-up" style={{ animationDelay: '80ms' }}>
            Revenue Operations
            <br className="hidden sm:block" /> Case Studies
          </h1>

          {/* Subheading */}
          <p
            className="text-center max-w-2xl mx-auto mb-16 animate-fade-in-up"
            style={{ animationDelay: '160ms' }}
          >
            {sortedProjects.length} case studies in forecasting, attribution, partner programs,
            commissions and retention, each with the problem, the approach and the measured result.
          </p>

          {/* Stats Grid */}
          <div className="animate-fade-in-up" style={{ animationDelay: '240ms' }}>
            <ProjectStats totalProjects={sortedProjects.length} />
          </div>
        </section>

        {/* Divider */}
        <div className="w-16 h-px bg-border mx-auto" />

        {/* Projects Section */}
        <section className={SECTION_RHYTHM.band} data-rhythm="band">
          {/* Section Header */}
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-12">
            <div>
              <h2 className="mb-2">All Case Studies</h2>
              <p>Explore case studies in revenue operations and data analytics</p>
            </div>
            <p>
              {filteredProjects.length} {filteredProjects.length === 1 ? 'project' : 'projects'}
            </p>
          </div>

          {/* Filters */}
          <div className="flex flex-col sm:flex-row gap-4 mb-8">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label="Search projects"
                placeholder="Search projects..."
                value={search}
                onChange={(e) => setSearch(e.target.value || null)}
                className="pl-10"
              />
            </div>
            {mounted ? (
              <Select
                value={category}
                onValueChange={(value) => setCategory(value === 'all' ? null : value)}
              >
                <SelectTrigger aria-label="Filter by category" className="w-full sm:w-48">
                  <SelectValue placeholder="All categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Skeleton className="h-control-md w-full sm:w-48 rounded-control" />
            )}
          </div>

          {/* Projects Grid */}
          {filteredProjects.length === 0 ? (
            <Card padding="md" className="text-center py-24">
              <div className="flex justify-center mb-4">
                <BarChart3 className="h-10 w-10 text-muted-foreground" />
              </div>
              <h3 className="mb-2">
                {initialProjects.length === 0 ? 'No projects yet' : 'No projects match your search'}
              </h3>
              <p>
                {initialProjects.length === 0
                  ? 'Projects are currently being updated'
                  : 'Try adjusting your search or filters'}
              </p>
              {initialProjects.length > 0 && (search || category !== 'all') && (
                <Button
                  variant="outline"
                  className="mt-6"
                  onClick={() => {
                    setSearch(null)
                    setCategory(null)
                  }}
                >
                  Clear filters
                </Button>
              )}
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {filteredProjects.map((project: Project, index: number) => (
                <ProjectCard key={project.id} project={project} index={index} />
              ))}
            </div>
          )}
        </section>

        {/* CTA Section */}
        <ProjectCTASection />
      </div>
    </main>
  )
}
