// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { prerender } from 'react-dom/static'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stripComments } from '@/lib/__tests__/source-scan'
import { PROJECT_COUNT } from '@/data/projects'
import { categoryLabel } from '@/lib/project-search'
import { getProjects } from '@/lib/projects'
import { ProjectsExplorer } from '../_components/projects-explorer'
import { ProjectsPageContent } from '../_components/projects-page-content'

const catalog = await getProjects()
const sorted = catalog
const categories = Array.from(new Set(sorted.map((p) => p.category).filter(Boolean)))

async function prerenderHtml(query: string): Promise<{ html: string; errors: unknown[] }> {
  const errors: unknown[] = []
  const { prelude } = await prerender(
    <NuqsTestingAdapter searchParams={query}>
      <ProjectsPageContent initialProjects={catalog} />
    </NuqsTestingAdapter>,
    { onError: (e) => void errors.push(e) }
  )
  return { html: await new Response(prelude).text(), errors }
}

type UrlUpdate = (e: { searchParams: URLSearchParams; options: { history: string } }) => void

function renderLive(query: string, onUrlUpdate: UrlUpdate = () => {}) {
  window.history.replaceState(null, '', `/projects${query}`)
  return render(
    <NuqsTestingAdapter searchParams={query} onUrlUpdate={onUrlUpdate}>
      <ProjectsExplorer projects={sorted} categories={categories} />
    </NuqsTestingAdapter>
  )
}

const cards = (root: ParentNode) => root.querySelectorAll('a[href^="/projects/"] article')
const trigger = () => screen.getByRole('combobox', { name: 'Filter by category' })
const searchBox = () => screen.getByLabelText('Search projects') as HTMLInputElement

/** The wrapper around each card: the parent of the link that contains the article. */
function cardWrappers(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll('a[href^="/projects/"]'))
    .filter((a) => a.querySelector('article'))
    .map((a) => a.parentElement as Element)
}

function expectNoFade(wrappers: Element[]) {
  expect(wrappers.length).toBeGreaterThan(0)
  for (const w of wrappers) {
    expect(w.className).not.toContain('animate-fade-in-up')
    expect(w.getAttribute('style') ?? '').not.toContain('animation')
  }
}

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('/projects prerender', () => {
  it('holds the unfiltered catalog with disabled controls whatever the URL says', async () => {
    const { html, errors } = await prerenderHtml('?category=revenue-ops&search=forecast')
    expect(errors).toEqual([])
    expect(html).toMatch(/<!--\$!--><template data-dgst=""/)

    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelectorAll('main article')).toHaveLength(PROJECT_COUNT)
    const select = doc.querySelector('button[role="combobox"][aria-label="Filter by category"]')
    expect(select?.hasAttribute('disabled')).toBe(true)
    expect(select?.textContent).toContain('All categories')
    const input = doc.querySelector('input[aria-label="Search projects"]') as HTMLInputElement
    expect(input.hasAttribute('disabled')).toBe(true)
    expect(input.getAttribute('value') ?? '').toBe('')
    expect(doc.body.textContent).toContain(`${PROJECT_COUNT} projects`)

    const tile = doc.querySelectorAll('[data-testid="project-stat-tile"]')[3]
    expect(tile?.textContent).toContain(String(PROJECT_COUNT))
    expect(tile?.textContent).not.toContain('+')
    expect(doc.body.textContent).toContain(`${PROJECT_COUNT} case studies`)
  })

  it('is identical for an unknown category and for a bare URL', async () => {
    const filtered = (await prerenderHtml('?category=revenue-ops&search=forecast')).html
    expect((await prerenderHtml('?category=not-a-category')).html).toBe(filtered)
    expect((await prerenderHtml('')).html).toBe(filtered)
  })

  it('renders no entrance fade on the fallback cards', async () => {
    const { html } = await prerenderHtml('')
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expectNoFade(cardWrappers(doc))
  })
})

describe('ProjectsExplorer (live)', () => {
  it.each(categories)('?category=%s lists only that category', (slug) => {
    renderLive(`?category=${slug}`)
    expect(cards(document.body)).toHaveLength(sorted.filter((p) => p.category === slug).length)
    expect(trigger().textContent).toBe(categoryLabel(slug))
    expect(trigger().hasAttribute('disabled')).toBe(false)
    expect(searchBox().disabled).toBe(false)
  })

  it('has at least two categories to filter by', () => {
    expect(categories.length).toBeGreaterThanOrEqual(2)
  })

  it('?search=forecast lists deal-funnel', () => {
    renderLive('?search=forecast')
    expect(document.querySelector('a[href="/projects/deal-funnel"]')).not.toBeNull()
  })

  it.each(['?category=bogus', '?category=Revenue%20Ops'])(
    'unknown category %s shows everything and drops the param with replace',
    async (query) => {
      const onUrlUpdate = vi.fn<UrlUpdate>()
      renderLive(query, onUrlUpdate)
      expect(cards(document.body)).toHaveLength(sorted.length)
      expect(trigger().textContent).toBe('All categories')
      await waitFor(() =>
        expect(
          onUrlUpdate.mock.calls.some(
            ([e]) => !e.searchParams.has('category') && e.options.history === 'replace'
          )
        ).toBe(true)
      )
    }
  )

  it('blank search shows everything and drops the param', async () => {
    const onUrlUpdate = vi.fn<UrlUpdate>()
    renderLive('?search=%20%20', onUrlUpdate)
    expect(searchBox().value).toBe('')
    expect(cards(document.body)).toHaveLength(sorted.length)
    await waitFor(() =>
      expect(onUrlUpdate.mock.calls.some(([e]) => !e.searchParams.has('search'))).toBe(true)
    )
  })

  it('keeps the space while typing and clears the param for spaces only', async () => {
    const onUrlUpdate = vi.fn<UrlUpdate>()
    renderLive('', onUrlUpdate)
    fireEvent.change(searchBox(), { target: { value: 'revenue ops' } })
    expect(searchBox().value).toBe('revenue ops')
    expect(cards(document.body).length).toBeLessThan(sorted.length)
    onUrlUpdate.mockClear()
    fireEvent.change(searchBox(), { target: { value: '   ' } })
    await waitFor(() => expect(onUrlUpdate).toHaveBeenCalled())
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.has('search')).toBe(false)
  })

  it('shows the empty state and Clear filters restores every project', () => {
    renderLive('?search=xyznonexistentproject123')
    expect(screen.getByText('No projects match your search')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(cards(document.body)).toHaveLength(sorted.length)
  })

  it('renders no entrance fade, and matches the prerendered card markup on the bare URL', async () => {
    const live = renderLive('')
    const bare = cardWrappers(live.container)
    expectNoFade(bare)
    live.unmount()
    renderLive('?category=bogus')
    expectNoFade(cardWrappers(document.body))
    renderLive('?search=forecast')
    expectNoFade(cardWrappers(document.body))

    const doc = new DOMParser().parseFromString((await prerenderHtml('')).html, 'text/html')
    const fallback = cardWrappers(doc)
    // useId values and SSR text-node separators (<!-- -->) differ; everything else must match.
    const markup = (w: Element) =>
      w.outerHTML.replace(/_r_[0-9a-z]+_/gi, '_r_').replaceAll('<!-- -->', '')
    // The shell sorts the catalog; the live list here is unsorted, so compare as sets.
    expect(fallback.map(markup).sort()).toEqual(bare.map(markup).sort())
  })
})

describe('boundary placement', () => {
  const dir = join(process.cwd(), 'src/app/projects/_components')
  const shell = stripComments(readFileSync(join(dir, 'projects-page-content.tsx'), 'utf8'))

  it('wraps the explorer in the single TabStateBoundary with a prerendered view fallback', () => {
    expect(shell.match(/<TabStateBoundary\b/g)).toHaveLength(1)
    const start = shell.indexOf('<TabStateBoundary')
    const span = shell.slice(start, shell.indexOf('</TabStateBoundary>'))
    expect(span).toContain('<ProjectsExplorer ')
    expect(span).toMatch(/fallback=\{[\s\S]*<ProjectsExplorerView[\s\S]*prerendered[\s\S]*\}/)
  })

  it('reads the URL only in projects-explorer.tsx', () => {
    for (const file of readdirSync(dir)) {
      const src = stripComments(readFileSync(join(dir, file), 'utf8'))
      expect(src.includes('useQueryState(')).toBe(file === 'projects-explorer.tsx')
    }
  })
})
