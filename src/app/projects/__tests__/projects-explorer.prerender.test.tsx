// @vitest-environment jsdom
// Fizz-only suite, kept in its own file so no client render follows a Fizz render in one realm.
import { describe, expect, it } from 'vitest'
import { PROJECT_COUNT } from '@/data/projects'
import { prerenderWithQuery } from '@/lib/__tests__/_shared/prerender'
import { ProjectsPageContent } from '../_components/projects-page-content'
import { cardWrappers, catalog, expectNoFade } from './_projects-explorer'

const shell = <ProjectsPageContent initialProjects={catalog} />

describe('/projects prerender', () => {
  it('holds the unfiltered catalog with disabled controls whatever the URL says', async () => {
    const { html, errors } = await prerenderWithQuery(
      '?category=revenue-ops&search=forecast',
      shell
    )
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
    const filtered = (await prerenderWithQuery('?category=revenue-ops&search=forecast', shell)).html
    expect((await prerenderWithQuery('?category=not-a-category', shell)).html).toBe(filtered)
    expect((await prerenderWithQuery('', shell)).html).toBe(filtered)
  })

  it('renders no entrance fade on the fallback cards', async () => {
    const { html } = await prerenderWithQuery('', shell)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expectNoFade(cardWrappers(doc))
  })
})
