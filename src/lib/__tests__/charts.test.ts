// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  chartCssVars,
  chartTints,
  segmentColors,
  chartConfig,
  legendProps,
  tooltipProps,
  tooltipStyles,
  TOOLTIP_SURFACE_CLASSES,
  gridStyles,
  axisStyles,
  formatters,
  formatValue,
} from '@/lib/charts'
import { tokenSpec } from './color-math'

const globalsCss = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')

describe('chartCssVars / segmentColors token surface', () => {
  it('every chartCssVars value is a var(--color-*) reference', () => {
    for (const value of Object.values(chartCssVars)) {
      expect(value).toMatch(/^var\(--color-[a-z0-9-]+\)$/)
    }
  })

  it('every referenced custom property is declared in globals.css', () => {
    const names = new Set(
      Object.values(chartCssVars).map((v) => /^var\((--color-[a-z0-9-]+)\)$/.exec(v)?.[1])
    )
    for (const name of names) {
      expect(globalsCss).toContain(`${name}:`)
    }
  })

  it('every chartTints value mixes a chart token with the card in sRGB', () => {
    const mix = /^color-mix\(in srgb, var\((--color-chart-[1-5])\) (\d+)%, var\(--color-card\)\)$/
    for (const [key, value] of Object.entries(chartTints)) {
      const m = mix.exec(value)
      expect(m, key).not.toBeNull()
      expect(m?.[1], key).toBe(`--color-chart-${key.replace('chart', '')}`)
      expect(Number(m?.[2]), key).toBeGreaterThan(0)
      expect(Number(m?.[2]), key).toBeLessThan(100)
    }
  })

  it('maps known segment names to token colors', () => {
    expect(segmentColors.Champions).toBe(chartCssVars.chart2)
    const allowed = new Set<string>(Object.values(chartCssVars))
    for (const value of Object.values(segmentColors)) {
      expect(allowed.has(value)).toBe(true)
    }
  })

  it('alias groups documented in charts.ts resolve to one colour each, and differ', () => {
    const spec = (key: keyof typeof chartCssVars) =>
      tokenSpec(globalsCss, /^var\((--color-[a-z0-9-]+)\)$/.exec(chartCssVars[key])?.[1] as string)
    const groups: Array<Array<keyof typeof chartCssVars>> = [
      ['primary', 'neutral', 'chart1', 'revenue'],
      ['success', 'positive', 'secondary', 'chart2', 'transactions'],
      ['warning', 'copper', 'chart3', 'commissions'],
      ['chart4', 'cac'],
      ['destructive', 'negative'],
    ]
    for (const group of groups) {
      expect(new Set(group.map(spec)).size, group.join(' = ')).toBe(1)
    }
    expect(new Set(groups.map((g) => spec(g[0] as keyof typeof chartCssVars))).size).toBe(
      groups.length
    )
  })

  it('--color-chart-5 is a palette token, not a chart key', () => {
    // Too close to chart-1 to tell apart in one chart (see charts.ts).
    expect(globalsCss).toContain('--color-chart-5:')
    expect(Object.values(chartCssVars)).not.toContain('var(--color-chart-5)')
  })

  it('segments drawn in one chart resolve to pairwise distinct colours', () => {
    const groups = [
      ['Champions', 'Loyal', 'Potential', 'At Risk', "Can't Lose"],
      ['Certified Partners', 'Legacy Partners', 'Direct Sales', 'Inactive Partners'],
      ['high', 'medium', 'low'],
    ] as const
    for (const group of groups) {
      const specs = group.map((name) => {
        const prop = /^var\((--color-[a-z0-9-]+)\)$/.exec(segmentColors[name])?.[1] as string
        return tokenSpec(globalsCss, prop)
      })
      expect(new Set(specs).size, group.join(', ')).toBe(group.length)
    }
  })

  it('legend and tooltip props force neutral text', () => {
    expect(legendProps.labelStyle.color).toBe(chartCssVars.text)
    expect(tooltipProps.itemStyle.color).toBe(chartCssVars.textStrong)
    expect(tooltipProps.labelStyle.color).toBe(chartCssVars.textStrong)
    expect(tooltipProps.contentStyle).toBe(tooltipStyles)
  })

  it('shared styles carry no raw colour literals and axis line has no opacity', () => {
    const literal = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/
    for (const style of [tooltipStyles, gridStyles, axisStyles]) {
      expect(JSON.stringify(style)).not.toMatch(literal)
    }
    expect(axisStyles.axisLine).not.toHaveProperty('strokeOpacity')
    expect(tooltipStyles.boxShadow).toBe('var(--shadow-lg)')
  })

  it('chartConfig sane defaults', () => {
    expect(chartConfig.animation.duration).toBeGreaterThan(0)
  })
})

describe('formatValue + formatters registry', () => {
  it('default formatter returns toString', () => {
    expect(formatValue(42)).toBe('42')
  })

  it('currency formatter returns $-prefixed value', () => {
    expect(formatValue(1000, 'currency')).toContain('$')
  })

  it('percentage formatter returns % suffix', () => {
    expect(formatValue(0.5, 'percentage')).toContain('%')
  })

  it('thousands formatter compacts large values', () => {
    expect(formatValue(2500, 'thousands')).toBe('2.5K')
  })

  it('keeps small values literal in thousands', () => {
    expect(formatValue(50, 'thousands')).toBe('50')
  })

  it('compact formatter compacts always', () => {
    expect(formatValue(2_000_000, 'compact')).toBe('2M')
  })

  it('formatters object exposes all keys', () => {
    expect(typeof formatters.default).toBe('function')
    expect(typeof formatters.currency).toBe('function')
    expect(typeof formatters.percentage).toBe('function')
  })
})

describe('retired hex palette', () => {
  it('does not export chartColors', async () => {
    const charts = await import('@/lib/charts')
    expect(Object.keys(charts)).not.toContain('chartColors')
  })
})

describe('one tooltip surface (25.1)', () => {
  it('tooltipStyles is popover tokens on the card radius', () => {
    expect(tooltipStyles).toEqual({
      backgroundColor: 'var(--color-popover)',
      borderRadius: 'var(--radius-card)',
      border: '1px solid var(--color-border)',
      color: 'var(--color-popover-foreground)',
      boxShadow: 'var(--shadow-lg)',
      padding: '12px',
    })
  })

  it('class twin matches the style object in both directions', () => {
    expect(TOOLTIP_SURFACE_CLASSES).toBe(
      'rounded-card border border-border bg-popover text-popover-foreground shadow-lg'
    )
    const pairs: ReadonlyArray<readonly [string, string, readonly string[]]> = [
      [tooltipStyles.borderRadius, 'var(--radius-card)', ['rounded-card']],
      [tooltipStyles.backgroundColor, 'var(--color-popover)', ['bg-popover']],
      [tooltipStyles.color, 'var(--color-popover-foreground)', ['text-popover-foreground']],
      [tooltipStyles.border, '1px solid var(--color-border)', ['border', 'border-border']],
      [tooltipStyles.boxShadow, 'var(--shadow-lg)', ['shadow-lg']],
    ]
    const classes = TOOLTIP_SURFACE_CLASSES.split(' ')
    const mapped: string[] = []
    for (const [actual, expected, cls] of pairs) {
      expect(actual).toBe(expected)
      for (const c of cls) {
        expect(classes, c).toContain(c)
        mapped.push(c)
      }
    }
    expect([...mapped].sort()).toEqual([...classes].sort())
  })

  const tooltipRootProblems = (source: string): string[] => {
    const problems: string[] = []
    if (
      !/import\s*\{[^}]*\bTOOLTIP_SURFACE_CLASSES\b[^}]*\}\s*from\s*'@\/lib\/charts'/.test(source)
    ) {
      problems.push('missing TOOLTIP_SURFACE_CLASSES import')
    }
    const body = source.replace(/^import[^\n]*\n/gm, '')
    for (const m of body.matchAll(
      /\b(rounded-lg|rounded-xl|bg-background|shadow-xl|bg-popover)\b/g
    )) {
      problems.push(`restates surface: ${m[1]}`)
    }
    return problems
  }

  it('chart.tsx and LeadSourcePieChart.tsx take the surface from charts.ts only', () => {
    for (const file of [
      'src/components/ui/chart.tsx',
      'src/app/projects/lead-attribution/_components/LeadSourcePieChart.tsx',
    ]) {
      const source = readFileSync(join(process.cwd(), file), 'utf8')
      expect(tooltipRootProblems(source), file).toEqual([])
    }
  })

  it('the detector reports planted violations', () => {
    const imp = "import { TOOLTIP_SURFACE_CLASSES } from '@/lib/charts'\n"
    expect(tooltipRootProblems(`${imp}cn(TOOLTIP_SURFACE_CLASSES, 'rounded-xl')`)).toContain(
      'restates surface: rounded-xl'
    )
    expect(tooltipRootProblems(`${imp}'p-3 rounded-xl bg-popover'`)).toEqual([
      'restates surface: rounded-xl',
      'restates surface: bg-popover',
    ])
    expect(tooltipRootProblems("cn('p-3')")).toContain('missing TOOLTIP_SURFACE_CLASSES import')
  })
})
