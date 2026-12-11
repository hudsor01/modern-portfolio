// @vitest-environment node
// Renders the blog cover through the real next/og pipeline (Satori + resvg) with the
// real `loadOgFonts()`. route.test.tsx mocks ImageResponse, so only this file proves the
// registered faces actually render and that their glyph coverage keeps Satori off the
// network (next/og fetches a Google font for any glyph no registered face maps).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))

import { GET } from '@/app/api/og/route'

const realFetch = globalThis.fetch
// next/og loads its own WASM through fetch on a `data:` URL; only http(s) is the network.
const networkCalls: string[] = []
const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input)
  if (url.startsWith('data:')) return realFetch(input, init)
  networkCalls.push(url)
  throw new Error('network disabled in test')
})

beforeEach(() => {
  networkCalls.length = 0
  vi.stubGlobal('fetch', fetchMock)
  // next/og logs (and swallows) a failed glyph fetch; the control case below triggers one.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function renderCover(title: string, category: string) {
  const query = new URLSearchParams({ variant: 'card', title, category })
  const res = await GET(new NextRequest(`http://localhost/api/og?${query.toString()}`))
  const png = Buffer.from(await res.arrayBuffer())
  return { res, png }
}

function pngSize(png: Buffer) {
  expect(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true)
  expect(png.toString('latin1', 12, 16)).toBe('IHDR')
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

describe('/api/og?variant=card real render', () => {
  it('renders a 1200x750 PNG for arrows, ≥, Latin-1 and Latin Extended-A with no network fetch', async () => {
    const { res, png } = await renderCover(
      'MQL → SQL handoffs: win rate ≥ 30% in Łódź, São Paulo and Kraków — “pipeline” for €5k™',
      'Revenue Operations'
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(pngSize(png)).toEqual({ width: 1200, height: 750 })
    expect(networkCalls).toEqual([])
  }, 30_000)

  it('renders the longest title (120 chars after the route cut) without a fetch', async () => {
    const { png } = await renderCover(
      'Pipeline reviews that change outcomes '.repeat(8),
      'Sales Technology'
    )
    expect(pngSize(png)).toEqual({ width: 1200, height: 750 })
    expect(networkCalls).toEqual([])
  }, 30_000)

  it('control: a glyph no registered face maps does reach the network', async () => {
    const { res } = await renderCover('Checklist ✓ done', 'Revenue Operations')
    expect(res.status).toBe(200)
    expect(networkCalls.some((u) => u.startsWith('https://fonts.googleapis.com/'))).toBe(true)
  }, 30_000)
})

describe('/api/og?variant=card face registration', () => {
  afterEach(() => {
    vi.doUnmock('@/lib/og-fonts')
    vi.resetModules()
  })

  /** The route with `loadOgFonts()` narrowed to the faces `keep` accepts. */
  async function routeWithFaces(keep: (name: string) => boolean) {
    vi.resetModules()
    vi.doMock('@/lib/og-fonts', async () => {
      const real = await vi.importActual<typeof import('@/lib/og-fonts')>('@/lib/og-fonts')
      return { loadOgFonts: async () => (await real.loadOgFonts()).filter((f) => keep(f.name)) }
    })
    return (await import('@/app/api/og/route')).GET
  }

  async function render(get: typeof GET, title: string) {
    const query = new URLSearchParams({ variant: 'card', title, category: 'Revenue Operations' })
    return Buffer.from(
      await (await get(new NextRequest(`http://localhost/api/og?${query}`))).arrayBuffer()
    )
  }

  it('draws the title in the brand faces, not in Geist', async () => {
    const brand = await render(GET, 'Pipeline reviews that change outcomes')
    const geistOnly = await render(
      await routeWithFaces((name) => name === 'Geist'),
      'Pipeline reviews that change outcomes'
    )
    expect(brand.equals(geistOnly)).toBe(false)
  }, 30_000)

  it('without the Geist fallback, an arrow or ≥ in the title reaches the network', async () => {
    await render(await routeWithFaces((name) => name !== 'Geist'), 'MQL → SQL: win rate ≥ 30%')
    expect(networkCalls.some((u) => u.startsWith('https://fonts.googleapis.com/'))).toBe(true)
  }, 30_000)
})
