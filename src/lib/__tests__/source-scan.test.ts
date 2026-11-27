// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { COLOR_FUNCTION, HEX_LITERAL, matchesIn, rel, stripComments, walk } from './source-scan'

describe('HEX_LITERAL', () => {
  it.each([`'#abc123'`, `"#fff"`, '`#1e4a7d33`'])('hits %s', (src) => {
    expect(matchesIn(src, HEX_LITERAL).length).toBe(1)
  })

  it.each(['url(#churnGradient)', 'url(#leadGradient)', 'id="revenueGradient"'])(
    'spares %s',
    (src) => {
      expect(matchesIn(src, HEX_LITERAL)).toEqual([])
    }
  )
})

describe('COLOR_FUNCTION', () => {
  it.each(["'rgba(0, 0, 0, 0.1)'", 'oklch(0.35 0.12 250)'])('hits %s', (src) => {
    expect(matchesIn(src, COLOR_FUNCTION).length).toBe(1)
  })

  it.each(['color-mix(in oklch, var(--color-chart-1) 20%, transparent)', 'label({ name })'])(
    'spares %s',
    (src) => {
      expect(matchesIn(src, COLOR_FUNCTION)).toEqual([])
    }
  )
})

describe('stripComments', () => {
  it('removes line and block comments', () => {
    expect(stripComments('a // avoids a duplicate, #117\nb')).not.toContain('#117')
    expect(stripComments('a /* #ffffff */ b')).not.toContain('#ffffff')
  })

  it('keeps string contents', () => {
    expect(stripComments(`x = 'https://example.com/#a'`)).toContain('https://example.com/#a')
    expect(stripComments(`x = "[stroke='#ccc']"`)).toContain(`[stroke='#ccc']`)
  })

  it('does not let a commented hex reach the scan', () => {
    expect(matchesIn('// #abcdef\nconst a = 1', HEX_LITERAL)).toEqual([])
  })
})

describe('walk', () => {
  it('returns a file root as itself', () => {
    expect(walk('src/lib/palette.ts').map(rel)).toEqual(['src/lib/palette.ts'])
  })

  it('skips __tests__', () => {
    const files = walk('src/lib').map(rel)
    expect(files.length).toBeGreaterThan(0)
    expect(files.some((f) => f.includes('__tests__'))).toBe(false)
  })
})
