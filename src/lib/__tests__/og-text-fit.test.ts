// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { fitLines, loadOgMetrics, parseFontMetrics } from '@/lib/og-text-fit'

const playfair = parseFontMetrics(readFileSync('src/lib/og-fonts/PlayfairDisplay-SemiBold.ttf'))
const spline = parseFontMetrics(readFileSync('src/lib/og-fonts/SplineSans-SemiBold.ttf'))

describe('parseFontMetrics (real brand TTFs)', () => {
  it('scales advances linearly with font size', () => {
    expect(playfair.width('Pipeline', 56)).toBeCloseTo(2 * playfair.width('Pipeline', 28), 6)
  })

  it('measures wide capitals wider than narrow letters, and per-character spacing adds up', () => {
    expect(playfair.width('W', 56)).toBeGreaterThan(1.5 * playfair.width('i', 56))
    expect(spline.width('W', 28)).toBeGreaterThan(1.5 * spline.width('i', 28))
    expect(spline.width('abc', 20, 3) - spline.width('abc', 20)).toBeCloseTo(9, 6)
  })

  it('applies GPOS pair kerning (both faces carry a kern feature)', () => {
    // Kerned pairs sit tighter than the sum of their glyphs.
    const kerned = playfair.width('AV', 56)
    expect(kerned).toBeLessThan(playfair.width('A', 56) + playfair.width('V', 56))
    expect(spline.width('AV', 56)).toBeLessThan(spline.width('A', 56) + spline.width('V', 56))
  })

  it('measures a glyph the face lacks in the fallback face', () => {
    const geist = parseFontMetrics(
      readFileSync('node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf')
    )
    const withFallback = parseFontMetrics(
      readFileSync('src/lib/og-fonts/PlayfairDisplay-SemiBold.ttf'),
      geist
    )
    expect(withFallback.width('✓', 40)).toBeCloseTo(geist.width('✓', 40), 6)
    expect(withFallback.width('✓', 40)).not.toBe(playfair.width('✓', 40))
  })

  it('rejects bytes that are not a TrueType font', () => {
    expect(() => parseFontMetrics(Buffer.from([0, 1, 0, 0]))).toThrow()
  })
})

const fitPage = (text: string, over: Partial<Parameters<typeof fitLines>[1]> = {}) =>
  fitLines(text, { metrics: playfair, fontSize: 56, width: 458, maxLines: 3, ...over })

const TITLE = 'Why pipeline reviews that change outcomes beat forecast calls every single time'

describe('fitLines', () => {
  it('returns text that wraps within maxLines unchanged', () => {
    expect(fitPage('Pipeline reviews')).toBe('Pipeline reviews')
    expect(fitPage('  Pipeline   reviews  ')).toBe('Pipeline reviews')
  })

  it('cuts an overlong title at a word boundary and appends one ellipsis', () => {
    const out = fitPage(TITLE)
    expect(out.endsWith('…')).toBe(true)
    expect(out.endsWith('……')).toBe(false)
    const stem = out.slice(0, -1)
    expect(TITLE.startsWith(stem)).toBe(true)
    // The next character of the original is a space: the cut is on a whole word.
    expect(TITLE[stem.length]).toBe(' ')
    expect(stem.length).toBeLessThan(TITLE.length)
  })

  it('keeps the longest prefix that fits', () => {
    const out = fitPage(TITLE)
    const stem = out.slice(0, -1)
    const nextWord = TITLE.slice(stem.length).trimStart().split(' ')[0]
    // One more word plus the ellipsis no longer fits, so fitting it cuts again.
    const longer = `${stem} ${nextWord}…`
    expect(fitPage(longer)).not.toBe(longer)
  })

  it('never ends mid-word, across many widths and lengths', () => {
    const words = TITLE.split(' ')
    for (const width of [300, 458, 700, 1072]) {
      for (let n = 1; n <= words.length; n++) {
        const text = words.slice(0, n).join(' ')
        const out = fitPage(text, { width, maxLines: 2 })
        if (out === text) continue
        const stem = out.slice(0, -1)
        expect(out.endsWith('…')).toBe(true)
        expect(words.join(' ').startsWith(stem)).toBe(true)
        expect(text[stem.length] === ' ' || stem === '').toBe(true)
      }
    }
  })

  it('strips trailing punctuation and spaces before the ellipsis', () => {
    const out = fitPage('Pipeline reviews, forecast calls: and more handoffs - everywhere', {
      width: 330,
      maxLines: 2,
    })
    expect(out).toMatch(/[A-Za-z0-9]…$/)
  })

  it('breaks after hyphens like the browser does', () => {
    expect(fitPage('Go-to-market-ready', { width: 400, maxLines: 3 })).toBe('Go-to-market-ready')
  })

  it('cuts a single word wider than the box by character, only then', () => {
    const word = 'Supercalifragilisticexpialidocious'
    const out = fitPage(word, { width: 458, maxLines: 1 })
    expect(out.endsWith('…')).toBe(true)
    expect(word.startsWith(out.slice(0, -1))).toBe(true)
    expect(out.length).toBeGreaterThan(1)
    expect(playfair.width(out, 56)).toBeLessThanOrEqual(458)
  })

  it('wraps a long word across lines before cutting it', () => {
    expect(fitPage('Supercalifragilisticexpialidocious', { width: 458, maxLines: 3 })).toBe(
      'Supercalifragilisticexpialidocious'
    )
  })

  it('fits a single line, measuring capitals and letter spacing when asked', () => {
    const category = 'Revenue Operations Strategy and Analytics'
    const opts = { metrics: spline, fontSize: 56, width: 1072, maxLines: 1, letterSpacing: 4.48 }
    const out = fitLines(category, { ...opts, uppercase: true })
    expect(out.endsWith('…')).toBe(true)
    expect(spline.width(out.toUpperCase(), 56, 4.48)).toBeLessThanOrEqual(1072)
    // Measuring the lower-case text instead would have let more through.
    expect(fitLines(category, opts).length).toBeGreaterThan(out.length)
  })
})

describe('loadOgMetrics', () => {
  it('parses the registered faces once and reuses the result', async () => {
    const first = await loadOgMetrics()
    expect(await loadOgMetrics()).toBe(first)
    expect(first.display.width('W', 56)).toBeCloseTo(playfair.width('W', 56), 6)
    expect(first.sans.width('W', 28)).toBeCloseTo(spline.width('W', 28), 6)
  })
})
