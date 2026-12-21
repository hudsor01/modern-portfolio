import { render } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { expect } from 'vitest'
import { getProjects } from '@/lib/projects'
import { ProjectsExplorer } from '../_components/projects-explorer'

export const catalog = await getProjects()
export const sorted = catalog
export const categories = Array.from(new Set(sorted.map((p) => p.category).filter(Boolean)))

export type UrlUpdate = (e: { searchParams: URLSearchParams; options: { history: string } }) => void

export function renderLive(query: string, onUrlUpdate: UrlUpdate = () => {}) {
  window.history.replaceState(null, '', `/projects${query}`)
  return render(
    <NuqsTestingAdapter searchParams={query} onUrlUpdate={onUrlUpdate}>
      <ProjectsExplorer projects={sorted} categories={categories} />
    </NuqsTestingAdapter>
  )
}

/** The wrapper around each card: the article's parent (the fade div). */
export function cardWrappers(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll('article')).map((a) => a.parentElement as Element)
}

export function expectNoFade(wrappers: Element[]) {
  expect(wrappers.length).toBeGreaterThan(0)
  for (const w of wrappers) {
    expect(w.className).not.toContain('animate-fade-in-up')
    expect(w.getAttribute('style') ?? '').not.toContain('animation')
  }
}

export function resetLocation() {
  window.history.replaceState(null, '', '/')
}
