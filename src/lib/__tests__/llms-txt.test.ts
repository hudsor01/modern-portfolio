// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { showcaseProjects } from '@/data/projects'
import { tools } from '@/data/tools'
import { SITE_ORIGIN } from '@/lib/absolute-url'
import { REVENUE_IMPACT, REVENUE_IMPACT_LABEL } from '@/lib/stats'

/**
 * public/llms.txt is static and cannot import the catalogs, so this test is the
 * sync: every tool and case study is listed, no unknown site URL appears, the
 * retired claims stay gone and the headline stat matches stats.ts.
 */
const read = () => readFileSync(join(process.cwd(), 'public/llms.txt'), 'utf8')

const FIXED_PATHS = [
  '',
  '/about',
  '/projects',
  '/blog',
  '/tools',
  '/resume',
  '/contact',
  '/api/blog/rss',
  '/sitemap.xml',
]

function llmsProblems(text: string): string[] {
  const problems: string[] = []
  if (!text.includes(`${SITE_ORIGIN}/tools)`)) problems.push('missing Tools hub link')
  for (const tool of tools) {
    if (!text.includes(`${SITE_ORIGIN}${tool.href}`) || !text.includes(tool.name)) {
      problems.push(`missing tool: ${tool.name}`)
    }
  }
  for (const project of showcaseProjects) {
    if (
      !text.includes(`${SITE_ORIGIN}/projects/${project.slug})`) ||
      !text.includes(project.title)
    ) {
      problems.push(`missing project: ${project.title}`)
    }
  }
  const known = new Set<string>([
    ...FIXED_PATHS,
    ...tools.map((tool) => tool.href),
    ...showcaseProjects.map((project) => `/projects/${project.slug}`),
  ])
  for (const match of text.matchAll(/https:\/\/richardwhudsonjr\.com([^\s)]*)/g)) {
    if (!known.has(match[1] ?? '')) problems.push(`unknown URL: ${match[0]}`)
  }
  if (/\bFAQ\b/i.test(text)) problems.push('claims an FAQ')
  if (/engineering blog/i.test(text)) problems.push('claims an engineering blog')
  if (/SalesLoft/.test(text)) problems.push('SalesLoft casing')
  if (!text.includes('Salesloft')) problems.push('missing Salesloft')
  if (!text.includes(`${REVENUE_IMPACT} ${REVENUE_IMPACT_LABEL}`))
    problems.push('stat line drifted')
  return problems
}

describe('public/llms.txt drift guard', () => {
  it('matches the catalogs and stats', () => {
    expect(llmsProblems(read())).toEqual([])
  })

  it('lists the 14 case studies', () => {
    expect(showcaseProjects).toHaveLength(14)
  })

  it('a missing tool line is one problem naming the tool', () => {
    const tool = tools[0]
    if (!tool) throw new Error('tools catalog is empty')
    const mutant = read()
      .split('\n')
      .filter((line) => !line.includes(tool.href))
      .join('\n')
    expect(llmsProblems(mutant)).toEqual([`missing tool: ${tool.name}`])
  })

  it('a missing project line is one problem naming the project', () => {
    const project = showcaseProjects[3]
    if (!project) throw new Error('showcase catalog is short')
    const mutant = read()
      .split('\n')
      .filter((line) => !line.includes(`/projects/${project.slug})`))
      .join('\n')
    expect(llmsProblems(mutant)).toEqual([`missing project: ${project.title}`])
  })

  it('a returned FAQ or engineering-blog claim is one problem each', () => {
    expect(llmsProblems(`${read()} FAQ`)).toEqual(['claims an FAQ'])
    expect(llmsProblems(`${read()} engineering blog`)).toEqual(['claims an engineering blog'])
  })

  it('SalesLoft casing fails twice (casing and missing Salesloft)', () => {
    const mutant = read().replaceAll('Salesloft', 'SalesLoft')
    expect(llmsProblems(mutant)).toEqual(['SalesLoft casing', 'missing Salesloft'])
  })

  it('an unknown site URL is one problem', () => {
    expect(llmsProblems(`${read()} ${SITE_ORIGIN}/nope`)).toEqual([
      `unknown URL: ${SITE_ORIGIN}/nope`,
    ])
  })

  it('a drifted stat line is one problem', () => {
    const mutant = read().replace(
      `${REVENUE_IMPACT} ${REVENUE_IMPACT_LABEL}`,
      '$4.8M+ Revenue Impact'
    )
    expect(llmsProblems(mutant)).toEqual(['stat line drifted'])
  })
})
