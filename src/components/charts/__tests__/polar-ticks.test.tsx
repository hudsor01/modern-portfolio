// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  POLAR_RADIUS_LABEL_GAP_EM,
  POLAR_TICK_FONT_PX,
  POLAR_WORD_LINE_EM,
  PolarRadiusTick,
  PolarWordTick,
  keepRadiusLabel,
  polarRingStep,
  polarWordBlock,
  polarWordDy,
  polarWordStack,
} from '../polar-ticks'
import { chartCssVars } from '@/lib/charts'

/** The radar's eight spokes as Recharts reports them: clockwise from 12 o'clock. */
const SPOKES = [90, 45, 0, -45, -90, -135, -180, -225]

function renderWordTick(value: string, coordinate: number, textAnchor: 'start' | 'middle' | 'end') {
  const { container } = render(
    <svg>
      <PolarWordTick x={120} y={40} textAnchor={textAnchor} payload={{ value, coordinate }} />
    </svg>
  )
  const text = container.querySelector('text')
  if (!text) throw new Error('PolarWordTick rendered no <text>')
  const all = [...text.querySelectorAll('tspan')]
  // A line is a tspan with a dy; the spaces between words are dy-less chunks.
  return {
    text,
    spans: all.filter((s) => s.hasAttribute('dy')),
    gaps: all.filter((s) => !s.hasAttribute('dy')),
  }
}

describe('polarWordStack', () => {
  it('grows labels above the centre upward, below it downward, and centres side labels', () => {
    expect(SPOKES.map(polarWordStack)).toEqual([
      'up',
      'up',
      'centre',
      'down',
      'down',
      'down',
      'centre',
      'up',
    ])
  })

  it('treats float noise at 3 and 9 o’clock as a side spoke, not a top or bottom one', () => {
    // sin(-180°) is -1.2e-16 in floating point, sin(180°) is 1.2e-16.
    expect(polarWordStack(-180)).toBe('centre')
    expect(polarWordStack(180)).toBe('centre')
    expect(polarWordStack(360)).toBe('centre')
    // A spoke one degree off the side is no longer a side spoke.
    expect(polarWordStack(1)).toBe('up')
    expect(polarWordStack(-1)).toBe('down')
  })
})

describe('polarWordDy', () => {
  const line = `${POLAR_WORD_LINE_EM}em`

  it('ends an upward stack on the anchor: the first line sits (lines - 1) lines above it', () => {
    expect(polarWordDy(2, 'up')).toEqual([`-${line}`, line])
    expect(polarWordDy(3, 'up')).toEqual([`-${2 * POLAR_WORD_LINE_EM}em`, line, line])
    expect(polarWordDy(1, 'up')).toEqual(['0em'])
  })

  it('starts a downward stack on the anchor with its first cap line', () => {
    expect(polarWordDy(2, 'down')).toEqual(['0.71em', line])
  })

  it('centres a side stack on the anchor', () => {
    // Centre of a two-line block: half a cap height down, half a line up.
    expect(polarWordDy(2, 'centre')).toEqual(['-0.245em', line])
    expect(polarWordDy(1, 'centre')).toEqual(['0.355em'])
  })

  it('never stacks an upper label downward (seeded: the down layout is not the up one)', () => {
    expect(polarWordDy(2, 'down')).not.toEqual(polarWordDy(2, 'up'))
    expect(Number.parseFloat(polarWordDy(2, 'up')[0] ?? '0')).toBeLessThan(0)
    expect(Number.parseFloat(polarWordDy(2, 'down')[0] ?? '0')).toBeGreaterThan(0)
  })
})

describe('polarWordBlock', () => {
  const font = { ascent: 12, descent: 3 }

  it('reaches from the first line’s ascent to the last line’s descent, per stack', () => {
    // Up: the last baseline is the anchor, the first sits one 14.4px line above it.
    expect(polarWordBlock(2, 'up', font)).toEqual({ above: 14.4 + 12, below: 3 })
    // Down: the first baseline is a 0.71em cap below the anchor.
    const down = polarWordBlock(2, 'down', font)
    expect(down.above).toBeCloseTo(12 - 8.52, 6)
    expect(down.below).toBeCloseTo(8.52 + 14.4 + 3, 6)
    // Centre: the block straddles the anchor.
    const centre = polarWordBlock(2, 'centre', font)
    expect(centre.above).toBeCloseTo(12 + 7.2 - 4.26, 6)
    expect(centre.below).toBeCloseTo(-7.2 + 4.26 + 14.4 + 3, 6)
  })

  it('agrees with the dy polarWordDy renders', () => {
    for (const stack of ['up', 'down', 'centre'] as const) {
      for (const lines of [1, 2, 3]) {
        const first = Number.parseFloat(polarWordDy(lines, stack)[0] ?? '0') * 12
        expect(polarWordBlock(lines, stack, font).above).toBeCloseTo(12 - first, 2)
      }
    }
  })

  it('grows by one line per extra word and is empty for no words', () => {
    const two = polarWordBlock(2, 'up', font)
    const three = polarWordBlock(3, 'up', font)
    expect(three.above - two.above).toBeCloseTo(14.4, 6)
    expect(polarWordBlock(0, 'up', font)).toEqual({ above: 0, below: 0 })
  })
})

describe('PolarWordTick', () => {
  const categories = [
    'Sales Efficiency',
    'Customer Success',
    'Lead Quality',
    'Forecast Reliability',
    'Process Automation',
    'Partner Enablement',
    'Data Accuracy',
    'Revenue Recognition',
  ]

  it('renders one line per word, and its own text is the full category with its spaces', () => {
    categories.forEach((category, i) => {
      const { text, spans } = renderWordTick(category, SPOKES[i] ?? 0, 'middle')
      expect(spans.map((s) => s.textContent)).toEqual(category.split(' '))
      // Not re-joined: the element's own text keeps the space between the words.
      expect(text.textContent).toBe(category)
    })
  })

  it('puts each space in a chunk of its own at the anchor, on the line before the next word', () => {
    const { text, gaps } = renderWordTick('Forecast Reliability', -45, 'end')
    expect(gaps).toHaveLength(1)
    const [gap] = gaps
    expect(gap?.textContent).toBe(' ')
    expect(gap?.getAttribute('x')).toBe('120')
    expect(gap?.hasAttribute('dy')).toBe(false)
    // Document order: first word, its trailing space chunk, then the next line.
    expect([...text.querySelectorAll('tspan')].map((s) => s.textContent)).toEqual([
      'Forecast',
      ' ',
      'Reliability',
    ])
  })

  it('a label run together without its space is caught (seeded)', () => {
    const { container } = render(
      <svg>
        <text>
          <tspan>Sales</tspan>
          <tspan>Efficiency</tspan>
        </text>
      </svg>
    )
    expect(container.querySelector('text')?.textContent).not.toBe('Sales Efficiency')
  })

  it('keeps Recharts’ anchor: every line restarts at the anchor x in its text-anchor', () => {
    for (const anchor of ['start', 'middle', 'end'] as const) {
      const { text } = renderWordTick('Process Automation', 0, anchor)
      expect(text.getAttribute('text-anchor')).toBe(anchor)
      expect(text.getAttribute('x')).toBe('120')
      expect(text.getAttribute('y')).toBe('40')
      for (const span of text.querySelectorAll('tspan')) expect(span.getAttribute('x')).toBe('120')
    }
  })

  it('stacks by spoke: up at 12 o’clock, down at 6, centred at 3', () => {
    const dyOf = (coordinate: number) =>
      renderWordTick('Sales Efficiency', coordinate, 'middle').spans.map((s) =>
        s.getAttribute('dy')
      )
    expect(dyOf(90)).toEqual(polarWordDy(2, 'up'))
    expect(dyOf(-90)).toEqual(polarWordDy(2, 'down'))
    expect(dyOf(0)).toEqual(polarWordDy(2, 'centre'))
  })

  it('paints the axis text token at the 12px floor, whatever fill Recharts passes', () => {
    const { container } = render(
      <svg>
        <PolarWordTick
          {...{ fill: '#ccc', stroke: 'none' }}
          x={0}
          y={0}
          textAnchor="start"
          payload={{ value: 'Lead Quality', coordinate: 0 }}
        />
      </svg>
    )
    const text = container.querySelector('text')
    expect(text?.getAttribute('fill')).toBe(chartCssVars.axis)
    expect(Number(text?.getAttribute('font-size'))).toBe(POLAR_TICK_FONT_PX)
    expect(POLAR_TICK_FONT_PX).toBeGreaterThanOrEqual(12)
  })

  it('splits on runs of whitespace without empty lines, and renders nothing for no label', () => {
    const { text, spans } = renderWordTick('  Net  Revenue Retention ', 90, 'middle')
    expect(spans.map((s) => s.textContent)).toEqual(['Net', 'Revenue', 'Retention'])
    expect(text.textContent).toBe('Net Revenue Retention')
    expect(renderWordTick('', 90, 'middle').text.textContent).toBe('')
    expect(renderWordTick('Revenue', 90, 'middle').gaps).toHaveLength(0)
  })
})

describe('polarRingStep', () => {
  it('spreads the ticks evenly from the inner radius to the outer one', () => {
    expect(polarRingStep(0, 100, 5)).toBe(25)
    expect(polarRingStep(40, 100, 5)).toBe(15)
    expect(polarRingStep(0, 90, 4)).toBe(30)
    expect(polarRingStep(0, 90, 1)).toBe(Number.POSITIVE_INFINITY)
  })

  it('a non-zero inner tick is not mistaken for the spacing (seeded: coordinate / index)', () => {
    // Inner radius 40, outer 100, 5 ticks: tick 1 sits at 55px. The old rule read
    // 55 / 1 = 55px of spacing and kept every label; the rings are 15px apart.
    const seededOldStep = 55 / 1
    expect(seededOldStep).toBeGreaterThanOrEqual(18)
    expect(polarRingStep(40, 100, 5)).toBeLessThan(18)
  })
})

describe('keepRadiusLabel', () => {
  const kept = (count: number, step: number) =>
    Array.from({ length: count }, (_, i) => i).filter((i) => keepRadiusLabel(i, count, step, 18))

  it('keeps every label when the rings are at least minStepPx apart', () => {
    expect(kept(5, 18)).toEqual([0, 1, 2, 3, 4])
    expect(kept(4, 30)).toEqual([0, 1, 2, 3])
  })

  it('drops every other label counted from the outermost, which always survives', () => {
    expect(kept(5, 13)).toEqual([0, 2, 4])
    expect(kept(4, 13)).toEqual([1, 3])
    expect(kept(6, 10)).toEqual([1, 3, 5])
    expect(kept(2, 10)).toEqual([1])
  })

  it('an even count keeps the domain maximum (seeded: odd-index parity drops it)', () => {
    const seededOldRule = (i: number) => i % 2 === 0
    expect(seededOldRule(3)).toBe(false) // index 3 of 4 is the outermost tick
    expect(keepRadiusLabel(3, 4, 10, 18)).toBe(true)
  })
})

describe('PolarRadiusTick', () => {
  const format = (v: unknown) => `${String(v)}%`
  const renderRadius = (index: number, value: number, stepPx: number, count = 5) =>
    render(
      <svg>
        <PolarRadiusTick
          x={50}
          y={60}
          index={index}
          payload={{ value, coordinate: index * stepPx }}
          format={format}
          count={count}
          stepPx={stepPx}
          minStepPx={18}
        />
      </svg>
    ).container.querySelector('text')

  it('draws an upright formatted label below and left of its tick point', () => {
    const text = renderRadius(4, 100, 25)
    expect(text?.textContent).toBe('100%')
    expect(text?.getAttribute('x')).toBe('50')
    expect(text?.getAttribute('y')).toBe('60')
    expect(text?.getAttribute('text-anchor')).toBe('end')
    expect(text?.getAttribute('dx')).toBe(`-${POLAR_RADIUS_LABEL_GAP_EM}em`)
    expect(POLAR_RADIUS_LABEL_GAP_EM).toBeGreaterThan(0)
    // The font box (1em ascent at 12px Spline Sans) starts at the tick point.
    expect(text?.getAttribute('dy')).toBe('1em')
    expect(text?.getAttribute('transform')).toBeNull()
    expect(text?.getAttribute('fill')).toBe(chartCssVars.axis)
    expect(Number(text?.getAttribute('font-size'))).toBe(POLAR_TICK_FONT_PX)
  })

  it('renders exactly the labels keepRadiusLabel keeps', () => {
    const shown = (step: number, count: number, values: number[]) =>
      values.map((value, index) => (renderRadius(index, value, step, count) ? value : null))
    expect(shown(18, 5, [60, 70, 80, 90, 100])).toEqual([60, 70, 80, 90, 100])
    expect(shown(13, 5, [60, 70, 80, 90, 100])).toEqual([60, null, 80, null, 100])
    expect(shown(13, 4, [70, 80, 90, 100])).toEqual([null, 80, null, 100])
  })
})
