import type { Project } from '@/types/project'

type Searchable = Pick<
  Project,
  'title' | 'description' | 'tags' | 'category' | 'displayMetrics' | 'results'
>

/** "revenue-ops" -> "Revenue Ops". One string for the Select items and the search haystack. */
export function categoryLabel(slug: string): string {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function haystack(project: Searchable): string {
  const parts: string[] = [
    project.title,
    project.description,
    ...(project.tags ?? []),
    categoryLabel(project.category),
    ...(project.displayMetrics ?? []).map((m) => m.label),
    ...(project.results ?? []).map((r) => r.metric),
  ]
  return fold(parts.join(' '))
}

/**
 * Category + every-word search over title, description, tags, category label and
 * metric/result labels. Case- and accent-insensitive; blank search means no search.
 * Linear time: one whitespace split and substring checks.
 */
export function filterProjects<T extends Searchable>(
  projects: readonly T[],
  query: { search: string; category: string }
): T[] {
  const words = fold(query.search)
    .split(/\s+/)
    .filter((w) => w !== '')
  return projects.filter((project) => {
    if (query.category !== 'all' && project.category !== query.category) return false
    if (words.length === 0) return true
    const text = haystack(project)
    return words.every((w) => text.includes(w))
  })
}
