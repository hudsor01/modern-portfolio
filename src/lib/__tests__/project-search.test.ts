// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { categoryLabel, filterProjects } from '@/lib/project-search'
import { getProjects } from '@/lib/projects'

type Searchable = Parameters<typeof filterProjects>[0][number]
type Fixture = Searchable & { longDescription: string; client: string; impact: string }

function make(over: Partial<Fixture> & { title: string }): Fixture {
  return {
    description: '',
    tags: [],
    category: 'revenue-ops',
    displayMetrics: null,
    results: null,
    longDescription: '',
    client: '',
    impact: '',
    ...over,
  } as Fixture
}

const titles = (list: readonly Searchable[]) => list.map((p) => p.title)

describe('categoryLabel', () => {
  it.each([
    ['revenue-ops', 'Revenue Ops'],
    ['data-analytics', 'Data Analytics'],
    ['business-intelligence', 'Business Intelligence'],
  ])('%s -> %s', (slug, label) => {
    expect(categoryLabel(slug)).toBe(label)
  })
})

describe('filterProjects', () => {
  it('finds deal-funnel for "forecast" through metric/result labels only', async () => {
    const catalog = await getProjects()
    const result = filterProjects(catalog, { search: 'forecast', category: 'all' })
    expect(result.map((p) => p.slug)).toContain('deal-funnel')
    const funnel = catalog.find((p) => p.slug === 'deal-funnel')
    expect(funnel).toBeDefined()
    const direct = [funnel?.title, funnel?.description, ...(funnel?.tags ?? [])]
      .join(' ')
      .toLowerCase()
    expect(direct).not.toContain('forecast')
  })

  const sample = [make({ title: 'A' }), make({ title: 'B' }), make({ title: 'C' })]
  it.each(['', '   ', '\t\n'])('blank search %j returns everything in order', (search) => {
    expect(titles(filterProjects(sample, { search, category: 'all' }))).toEqual(['A', 'B', 'C'])
  })

  const pr = make({ title: 'Pipeline Review', tags: ['Salesforce'] })
  it.each([
    ['pipeline salesforce', 1],
    ['SALESFORCE pipeline', 1],
    ['pipeline hubspot', 0],
  ])('multi-word AND: %s -> %i', (search, count) => {
    expect(filterProjects([pr], { search, category: 'all' })).toHaveLength(count)
  })

  it.each([
    ['Café Résumé Analytics', 'cafe'],
    ['Café Résumé Analytics', 'RESUME'],
    ['Café Résumé Analytics', 'résumé'],
    ['Cafe', 'café'],
  ])('folds case and accents: %s / %s', (title, search) => {
    expect(filterProjects([make({ title })], { search, category: 'all' })).toHaveLength(1)
  })

  it.each(['revenue ops', 'ops'])('matches category label: %s', (search) => {
    expect(
      filterProjects([make({ title: 'X', category: 'revenue-ops' })], { search, category: 'all' })
    ).toHaveLength(1)
  })

  it('matches tags', () => {
    expect(
      filterProjects([make({ title: 'X', tags: ['Recharts'] })], {
        search: 'recharts',
        category: 'all',
      })
    ).toHaveLength(1)
  })

  const metrics = make({
    title: 'M',
    displayMetrics: [{ label: 'Win Rate', value: '94%', iconName: 'x' }],
    results: [{ metric: 'Cycle Time', before: '$4.2M', after: '9d', improvement: '+31%' }],
  } as Partial<Fixture> & { title: string })

  it.each(['win rate', 'cycle time'])('matches metric/result label: %s', (search) => {
    expect(filterProjects([metrics], { search, category: 'all' })).toHaveLength(1)
  })

  it.each(['94%', '4.2m', '31%', '9d'])('never matches metric figures: %s', (search) => {
    expect(filterProjects([metrics], { search, category: 'all' })).toEqual([])
  })

  it.each(['longword', 'clientword', 'impactword'])(
    'never matches excluded field: %s',
    (search) => {
      const p = make({
        title: 'X',
        longDescription: 'longword',
        client: 'clientword',
        impact: 'impactword',
      })
      expect(filterProjects([p], { search, category: 'all' })).toEqual([])
    }
  )

  it('filters by category, alone and combined with search', () => {
    const list = [
      make({ title: 'One', category: 'revenue-ops' }),
      make({ title: 'Two', category: 'data-analytics' }),
    ]
    expect(filterProjects(list, { search: '', category: 'all' })).toHaveLength(2)
    expect(titles(filterProjects(list, { search: '', category: 'data-analytics' }))).toEqual([
      'Two',
    ])
    expect(filterProjects(list, { search: 'one', category: 'data-analytics' })).toEqual([])
    expect(filterProjects(list, { search: '', category: 'nope' })).toEqual([])
  })

  it('does not mutate the input and keeps input order', () => {
    const list = [make({ title: 'B x' }), make({ title: 'A x' })]
    const copy = [...list]
    expect(titles(filterProjects(list, { search: 'x', category: 'all' }))).toEqual(['B x', 'A x'])
    expect(list).toEqual(copy)
  })
})
