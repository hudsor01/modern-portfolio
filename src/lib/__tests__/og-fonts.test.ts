// @vitest-environment node
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../../../next.config.js'

vi.mock('server-only', () => ({}))

const FONT_DIR = join(process.cwd(), 'src', 'lib', 'og-fonts')
const FILES = ['PlayfairDisplay-SemiBold.ttf', 'SplineSans-SemiBold.ttf']
const FACES = ['Playfair Display', 'Spline Sans']
const GEIST = join(process.cwd(), 'node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf')
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)
// What a cover title can use without Satori fetching a Google font mid-render: every
// code point here is mapped by a brand face or by next/og's Geist, registered last.
const FALLBACK_CODE_POINTS = [
  ...range(0xa0, 0xff), // Latin-1
  ...range(0x100, 0x17f), // Latin Extended-A, minus GEIST_GAPS
  0x2010, 0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021,
  0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2116, 0x2122,
  ...range(0x2190, 0x2195), // arrows
  0x00b1, 0x2212, 0x221e, 0x2248, 0x2260, 0x2264, 0x2265,
] // biome-ignore format: dense list
// Latin Extended-A letters no registered face maps (Geist lacked them before the brand
// faces too): Ĕĕ Ĭĭ ĸ Ŀŀ ŉ Ŏŏ ſ.
const GEIST_GAPS = [0x114, 0x115, 0x12c, 0x12d, 0x138, 0x13f, 0x140, 0x149, 0x14e, 0x14f, 0x17f]

const REQUIRED_CODE_POINTS = [
  ...Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => 0x20 + i),
  0x00a0, 0x00e9, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x20ac, 0x2122,
] // biome-ignore format: dense list

/** Code points mapped by the (3,1) format 4 or (3,10) format 12 cmap subtable. */
function mappedCodePoints(buf: Buffer): Set<number> {
  let cmap = -1
  for (let i = 0; i < buf.readUInt16BE(4); i++) {
    const rec = 12 + i * 16
    if (buf.toString('latin1', rec, rec + 4) === 'cmap') cmap = buf.readUInt32BE(rec + 8)
  }
  const out = new Set<number>()
  if (cmap < 0) return out
  for (let i = 0; i < buf.readUInt16BE(cmap + 2); i++) {
    const rec = cmap + 4 + i * 8
    const platform = buf.readUInt16BE(rec)
    const encoding = buf.readUInt16BE(rec + 2)
    const sub = cmap + buf.readUInt32BE(rec + 4)
    const format = buf.readUInt16BE(sub)
    if (platform === 3 && encoding === 1 && format === 4) {
      const segs = buf.readUInt16BE(sub + 6) / 2
      const ends = sub + 14
      const starts = ends + segs * 2 + 2
      const deltas = starts + segs * 2
      const ranges = deltas + segs * 2
      for (let s = 0; s < segs; s++) {
        const end = buf.readUInt16BE(ends + s * 2)
        const start = buf.readUInt16BE(starts + s * 2)
        const delta = buf.readInt16BE(deltas + s * 2)
        const rOff = buf.readUInt16BE(ranges + s * 2)
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let glyph: number
          if (rOff === 0) glyph = (c + delta) & 0xffff
          else {
            const g = buf.readUInt16BE(ranges + s * 2 + rOff + (c - start) * 2)
            glyph = g === 0 ? 0 : (g + delta) & 0xffff
          }
          if (glyph !== 0) out.add(c)
        }
      }
    } else if (platform === 3 && encoding === 10 && format === 12) {
      for (let g = 0; g < buf.readUInt32BE(sub + 12); g++) {
        const grp = sub + 16 + g * 12
        const start = buf.readUInt32BE(grp)
        const end = buf.readUInt32BE(grp + 4)
        for (let c = start; c <= end; c++) out.add(c)
      }
    }
  }
  return out
}

afterEach(() => {
  vi.resetModules()
  vi.doUnmock('node:fs/promises')
})

describe('loadOgFonts', () => {
  it('resolves to the two 600 brand faces, then Geist 400, as TrueType/OpenType data', async () => {
    const { loadOgFonts } = await import('@/lib/og-fonts')
    const fonts = await loadOgFonts()
    expect(fonts.map(({ name, weight, style }) => ({ name, weight, style }))).toEqual([
      ...FACES.map((name) => ({ name, weight: 600, style: 'normal' })),
      { name: 'Geist', weight: 400, style: 'normal' },
    ])
    expect(fonts[2]?.data.equals(readFileSync(GEIST))).toBe(true)
    for (const font of fonts) {
      const magic = font.data.subarray(0, 4)
      const tag = magic.toString('latin1')
      expect(
        magic.equals(Buffer.from([0, 1, 0, 0])) || tag === 'true' || tag === 'OTTO',
        `${font.name} magic`
      ).toBe(true)
      expect(tag).not.toBe('wOF2')
    }
  })

  it('maps every required code point in each face', () => {
    for (const [i, file] of FILES.entries()) {
      const mapped = mappedCodePoints(readFileSync(join(FONT_DIR, file)))
      const missing = REQUIRED_CODE_POINTS.filter((c) => !mapped.has(c))
      expect(
        missing.map((c) => `U+${c.toString(16).toUpperCase().padStart(4, '0')}`),
        `${FACES[i]} missing`
      ).toEqual([])
    }
  })

  it('maps every fallback code point in some registered face, except the known Geist gaps', () => {
    const maps = [...FILES.map((f) => join(FONT_DIR, f)), GEIST].map((f) =>
      mappedCodePoints(readFileSync(f))
    )
    const unmapped = FALLBACK_CODE_POINTS.filter((c) => !maps.some((m) => m.has(c)))
    expect(unmapped).toEqual(GEIST_GAPS)
  })

  it('keeps each TTF under 60 KB and the pair under 120 KB, with OFL licences beside them', () => {
    const sizes = FILES.map((f) => statSync(join(FONT_DIR, f)).size)
    for (const size of sizes) expect(size).toBeLessThanOrEqual(61_440)
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(122_880)
    expect(existsSync(join(FONT_DIR, 'OFL-PlayfairDisplay.txt'))).toBe(true)
    expect(existsSync(join(FONT_DIR, 'OFL-SplineSans.txt'))).toBe(true)
  })

  it('returns the same promise on a second call and reads each file once', async () => {
    const readFile = vi.fn(async (...args: unknown[]) => {
      const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
      return real.readFile(args[0] as string)
    })
    vi.doMock('node:fs/promises', () => ({ readFile }))
    const { loadOgFonts } = await import('@/lib/og-fonts')
    const first = loadOgFonts()
    expect(loadOgFonts()).toBe(first)
    await first
    expect(readFile).toHaveBeenCalledTimes(3)
  })

  it('clears the cache when a read fails, so a later call retries', async () => {
    let calls = 0
    vi.doMock('node:fs/promises', async () => {
      const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
      return {
        readFile: (path: string) => {
          calls++
          return calls === 1 ? Promise.reject(new Error('ENOENT')) : real.readFile(path)
        },
      }
    })
    const { loadOgFonts } = await import('@/lib/og-fonts')
    await expect(loadOgFonts()).rejects.toThrow('ENOENT')
    await expect(loadOgFonts()).resolves.toHaveLength(3)
  })
})

describe('next.config.js', () => {
  it('traces the og fonts and the headshot into the /api/og function', () => {
    const includes = nextConfig.outputFileTracingIncludes?.['/api/og']
    expect(includes).toEqual([
      './src/lib/og-fonts/**',
      './node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf',
      './public/images/richard.jpg',
    ])
    for (const entry of includes ?? []) {
      expect(entry).not.toContain('public/**')
      expect(entry).not.toContain('public/images/**')
    }
  })
})
