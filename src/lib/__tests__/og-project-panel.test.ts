// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/og-fonts', async () => {
  const { readFileSync } = await import('node:fs')
  const face = (name: string, path: string) => ({
    name,
    data: readFileSync(path),
    weight: 600,
    style: 'normal',
  })
  return {
    loadOgFonts: async () => [
      face('Playfair Display', 'src/lib/og-fonts/PlayfairDisplay-SemiBold.ttf'),
      face('Spline Sans', 'src/lib/og-fonts/SplineSans-SemiBold.ttf'),
      face('Geist', 'node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf'),
    ],
  }
})

import { showcaseProjects } from '@/data/projects'
import {
  PANEL_TEXT_WIDTH_PX,
  PANEL_VALUE_MAX_PX,
  PANEL_VALUE_MIN_PX,
  panelValueSize,
  panelValueTexts,
} from '@/lib/og-project-panel'
import { fitFontSize, loadOgMetrics } from '@/lib/og-text-fit'
import { buildProjectPreview } from '@/lib/project-preview'

describe('fitFontSize', () => {
  it('returns the largest whole size at which every text fits, never above max or below min', async () => {
    const { sans } = await loadOgMetrics()
    const options = { metrics: sans, maxSize: 28, minSize: 20, width: 300 }
    expect(fitFontSize(['1'], options)).toBe(28)
    const size = fitFontSize(['15 hours/week → 5 hours/week'], options)
    expect(size).toBeLessThan(28)
    expect(size).toBeGreaterThanOrEqual(20)
    expect(sans.width('15 hours/week → 5 hours/week', size)).toBeLessThanOrEqual(300)
    if (size > 20) expect(sans.width('15 hours/week → 5 hours/week', size + 1)).toBeGreaterThan(285)
    expect(fitFontSize(['x'.repeat(200)], options)).toBe(20)
  })

  it('measures the arrow in Geist (Spline Sans has no glyph for it)', async () => {
    const { sans } = await loadOgMetrics()
    const { readFileSync } = await import('node:fs')
    const { parseFontMetrics } = await import('@/lib/og-text-fit')
    const bare = parseFontMetrics(readFileSync('src/lib/og-fonts/SplineSans-SemiBold.ttf'))
    const geist = parseFontMetrics(
      readFileSync('node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf')
    )
    expect(sans.width('→', 100)).toBeCloseTo(geist.width('→', 100), 6)
    expect(bare.width('→', 100)).not.toBeCloseTo(geist.width('→', 100), 1)
  })
})

describe('project card panel values (real metrics, every catalog project)', () => {
  it.each(showcaseProjects.map((p) => [p.slug, p] as const))(
    '%s: every value line fits the panel on one line at the chosen size',
    async (_slug, project) => {
      const { sans } = await loadOgMetrics()
      const model = buildProjectPreview(project)
      const size = panelValueSize(model, await loadOgMetrics())
      expect(size).toBeLessThanOrEqual(PANEL_VALUE_MAX_PX)
      expect(size).toBeGreaterThanOrEqual(PANEL_VALUE_MIN_PX)
      for (const text of panelValueTexts(model)) {
        expect(sans.width(text, size)).toBeLessThanOrEqual(PANEL_TEXT_WIDTH_PX)
      }
    }
  )

  it('shrinks revenue-kpi below the spec size, to one size shared by its rows', async () => {
    const { sans } = await loadOgMetrics()
    const project = showcaseProjects.find((p) => p.slug === 'revenue-kpi')
    const model = buildProjectPreview(project as NonNullable<typeof project>)
    const texts = panelValueTexts(model)
    expect(texts).toContain('15 hours/week → 5 hours/week')
    expect(sans.width('15 hours/week → 5 hours/week', PANEL_VALUE_MAX_PX)).toBeGreaterThan(
      PANEL_TEXT_WIDTH_PX
    )
    expect(panelValueSize(model, await loadOgMetrics())).toBeLessThan(PANEL_VALUE_MAX_PX)
  })
})
