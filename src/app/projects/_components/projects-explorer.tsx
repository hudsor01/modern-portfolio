'use client'

import { parseAsString, parseAsStringLiteral, throttle, useQueryState } from 'nuqs'
import { useEffect, useMemo } from 'react'
import { BarChart3, Search } from 'lucide-react'
import { ProjectCard } from '@/components/projects/project-card'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { categoryLabel, filterProjects } from '@/lib/project-search'
import type { Project } from '@/types/project'

interface ProjectsExplorerViewProps {
  projects: Project[]
  catalogSize: number
  categories: string[]
  search: string
  category: string
  prerendered?: boolean
  onSearchChange?: (value: string) => void
  onCategoryChange?: (value: string) => void
  onClear?: () => void
}

/**
 * Count, filters and list. Shared by the prerendered fallback (`prerendered`: the
 * controls are disabled until the browser renders the live explorer) and the live
 * explorer, so both trees carry the same markup. Returns two siblings so they sit
 * in the shell's header grid.
 */
export function ProjectsExplorerView({
  projects,
  catalogSize,
  categories,
  search,
  category,
  prerendered = false,
  onSearchChange,
  onCategoryChange,
  onClear,
}: ProjectsExplorerViewProps) {
  const filtered = search.trim() !== '' || category !== 'all'
  return (
    <>
      <p className="mt-4 mb-12 md:col-start-2 md:row-start-1 md:mt-0 md:self-end">
        {projects.length} {projects.length === 1 ? 'project' : 'projects'}
      </p>
      <div className="md:col-span-2">
        <div className="flex flex-col sm:flex-row gap-4 mb-8">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search projects"
              placeholder="Search projects..."
              value={search}
              onChange={(e) => onSearchChange?.(e.target.value)}
              disabled={prerendered}
              className={cn('pl-10', prerendered && 'disabled:opacity-100')}
            />
          </div>
          <Select value={category} onValueChange={onCategoryChange} disabled={prerendered}>
            <SelectTrigger
              aria-label="Filter by category"
              className={cn('w-full sm:w-48', prerendered && 'disabled:opacity-100')}
            >
              {prerendered ? (
                <SelectValue>All categories</SelectValue>
              ) : (
                <SelectValue placeholder="All categories" />
              )}
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {categoryLabel(cat)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {projects.length === 0 ? (
          <Card padding="md" className="text-center py-24">
            <div className="flex justify-center mb-4">
              <BarChart3 className="h-10 w-10 text-muted-foreground" />
            </div>
            <h3 className="mb-2">
              {catalogSize === 0 ? 'No projects yet' : 'No projects match your search'}
            </h3>
            <p>
              {catalogSize === 0
                ? 'Projects are currently being updated'
                : 'Try adjusting your search or filters'}
            </p>
            {catalogSize > 0 && !prerendered && filtered && (
              <Button variant="outline" className="mt-6" onClick={onClear}>
                Clear filters
              </Button>
            )}
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {projects.map((project, index) => (
              <ProjectCard key={project.id} project={project} index={index} animate={false} />
            ))}
          </div>
        )}
      </div>
    </>
  )
}

/**
 * The only reader of ?search= and ?category=. Rendered inside TabStateBoundary, so
 * it never runs during the static prerender.
 */
export function ProjectsExplorer({
  projects,
  categories,
}: {
  projects: Project[]
  categories: string[]
}) {
  const slugs = useMemo(() => ['all', ...categories], [categories])
  const [search, setSearch] = useQueryState(
    'search',
    parseAsString.withDefault('').withOptions({ limitUrlUpdates: throttle(300) })
  )
  const [category, setCategory] = useQueryState(
    'category',
    parseAsStringLiteral(slugs).withDefault('all')
  )

  // An unknown category or a whitespace-only search is shown as the default but
  // nuqs leaves the raw param in the URL; drop it. Idempotent: once the raw URL is
  // clean this does nothing, and it never touches a valid value, so re-running
  // cannot clobber typing.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search)
    const rawCategory = raw.get('category')
    if (rawCategory !== null && !slugs.includes(rawCategory)) void setCategory(null)
    const rawSearch = raw.get('search')
    if (rawSearch !== null && rawSearch.trim() === '') void setSearch(null)
  }, [slugs, setCategory, setSearch])

  const shown = filterProjects(projects, { search, category })

  return (
    <ProjectsExplorerView
      projects={shown}
      catalogSize={projects.length}
      categories={categories}
      search={search}
      category={category}
      onSearchChange={(v) => void setSearch(v.trim() === '' ? null : v)}
      onCategoryChange={(v) => void setCategory(v === 'all' ? null : v)}
      onClear={() => {
        void setSearch(null)
        void setCategory(null)
      }}
    />
  )
}
