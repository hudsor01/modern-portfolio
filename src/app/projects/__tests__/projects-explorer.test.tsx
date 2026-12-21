// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stripComments } from '@/lib/__tests__/source-scan'
import { categoryLabel } from '@/lib/project-search'
import { categories, renderLive, resetLocation, sorted, type UrlUpdate } from './_projects-explorer'

const cards = (root: ParentNode) => root.querySelectorAll('article')
const trigger = () => screen.getByRole('combobox', { name: 'Filter by category' })
const searchBox = () => screen.getByLabelText('Search projects') as HTMLInputElement

afterEach(resetLocation)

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
