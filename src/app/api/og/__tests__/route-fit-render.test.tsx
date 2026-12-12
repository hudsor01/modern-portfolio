// @vitest-environment node
// Real render (Satori + resvg, real fonts) of cards with text too long for their box:
// the text handed to Satori must already be cut at a whole word, so Satori's own
// character-level clamp never fires. Set OG_FIT_PNG_DIR to keep the PNGs for inspection.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { findFirstMock, elements } = vi.hoisted(() => ({
  findFirstMock: vi.fn(),
  elements: [] as unknown[],
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: { query: { blogPosts: { findFirst: findFirstMock } } } }))
vi.mock('next/og', async () => {
  const actual = await vi.importActual<typeof import('next/og')>('next/og')
  return {
    ImageResponse: class extends actual.ImageResponse {
      constructor(element: never, options?: never) {
        super(element, options)
        elements.push(element)
      }
    },
  }
})

import { GET } from '@/app/api/og/route'
import { PANEL_TEXT_WIDTH_PX } from '@/lib/og-project-panel'
import { loadOgMetrics } from '@/lib/og-text-fit'

const LONG_TITLE = 'Why pipeline reviews that change outcomes beat forecast calls every single time'
const outDir = process.env.OG_FIT_PNG_DIR

interface El {
  props?: { style?: Record<string, unknown>; children?: unknown }
}

/** Text children of every node whose style matches `style`. */
function textOf(node: unknown, style: Record<string, unknown>, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out
  const el = node as El
  const children = el.props?.children
  const matches = Object.entries(style).every(([k, v]) => el.props?.style?.[k] === v)
  if (matches && typeof children === 'string') out.push(children)
  for (const child of Array.isArray(children) ? children : [children]) textOf(child, style, out)
  return out
}

function expectWholeWordCut(fitted: string, original: string) {
  expect(fitted.endsWith('…')).toBe(true)
  const stem = fitted.slice(0, -1)
  expect(original.startsWith(stem)).toBe(true)
  expect(original[stem.length]).toBe(' ')
}

/** The panel's value lines: Spline Sans nodes holding a "before → after" or "N% improvement" string. */
function valueNodes(node: unknown, out: { text: string; style: Record<string, unknown> }[] = []) {
  if (!node || typeof node !== 'object') return out
  const el = node as El
  const children = el.props?.children
  const style = el.props?.style
  if (
    typeof children === 'string' &&
    style?.fontFamily === 'Spline Sans' &&
    style.marginTop === '4px' &&
    /→| improvement$/u.test(children)
  )
    out.push({ text: children, style })
  for (const child of [children].flat(Number.POSITIVE_INFINITY)) valueNodes(child, out)
  return out
}

async function render(query: string, name: string) {
  const res = await GET(new NextRequest(`http://localhost/api/og?${query}`))
  const png = Buffer.from(await res.arrayBuffer())
  if (outDir) {
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, `${name}.png`), png)
  }
  return elements.at(-1)
}

beforeEach(() => {
  elements.length = 0
})

describe('/api/og fits clamped text at word boundaries (real render)', () => {
  it('post card heading ends on a whole word, not mid-word', async () => {
    findFirstMock.mockResolvedValue({ title: LONG_TITLE, category: { name: 'Revenue Operations' } })
    const element = await render('post=probe', 'post-fit')
    const [heading] = textOf(element, { fontFamily: 'Playfair Display', fontSize: '56px' })
    expect(heading).toBeDefined()
    expectWholeWordCut(heading as string, LONG_TITLE)
  }, 30_000)

  it('cover title ends on a whole word', async () => {
    const title = `${LONG_TITLE}, then the same again for the quarter after`
    findFirstMock.mockResolvedValue({ title, category: { name: 'Revenue Operations' } })
    const element = await render('post=probe&variant=card', 'cover-fit')
    const [heading] = textOf(element, { fontFamily: 'Playfair Display', fontSize: '88px' })
    expectWholeWordCut(heading as string, title.slice(0, 120))
  }, 30_000)

  it('cover category that cannot fit one line ends on a whole word', async () => {
    const category = 'Revenue Operations Strategy Analytics Forecasting'
    findFirstMock.mockResolvedValue({ title: 'Short title', category: { name: category } })
    const element = await render('post=probe&variant=card', 'cover-category-fit')
    const [label] = textOf(element, { fontFamily: 'Spline Sans', letterSpacing: '0.08em' })
    expectWholeWordCut(label as string, category)
  }, 30_000)

  it('project card renders with fitted title, subtitle and rows', async () => {
    const element = await render('project=revenue-kpi', 'project-fit')
    const texts = textOf(element, { fontFamily: 'Playfair Display', fontSize: '48px' })
    expect(texts).toHaveLength(1)
    expect(texts[0]).not.toMatch(/\S…$/u)
  }, 30_000)

  it('project card value lines never wrap: one shared size, measured to fit the panel', async () => {
    const element = await render('project=revenue-kpi', 'project-kpi-fixed')
    const { sans } = await loadOgMetrics()
    const values = valueNodes(element)
    expect(values.map((v) => v.text)).toContain('15 hours/week → 5 hours/week')
    const sizes = new Set(values.map((v) => v.style.fontSize))
    expect(sizes.size).toBe(1)
    const size = Number.parseInt([...sizes][0] as string, 10)
    expect(size).toBeLessThan(28)
    for (const { text, style } of values) {
      expect(style.whiteSpace).toBe('nowrap')
      expect(sans.width(text, size)).toBeLessThanOrEqual(PANEL_TEXT_WIDTH_PX)
    }
  }, 30_000)

  it('renders partnership-program-implementation with figures on one line', async () => {
    const element = await render(
      'project=partnership-program-implementation',
      'project-partnership-fixed'
    )
    const values = valueNodes(element)
    expect(values.length).toBeGreaterThan(0)
    for (const { style } of values) expect(style.whiteSpace).toBe('nowrap')
  }, 30_000)
})
