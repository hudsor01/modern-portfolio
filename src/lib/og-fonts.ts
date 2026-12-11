import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

interface OgFont {
  name: string
  data: Buffer
  weight: 400 | 600
  style: 'normal'
}

// Every read below is a literal path, so Turbopack traces exactly that file. A dynamic
// path (`join(process.cwd(), file)`) makes it trace the whole project, src/ and public/
// included, into the /api/og function (check:server-runtime fails the build on that).
const readPlayfair = () =>
  readFile(join(process.cwd(), 'src/lib/og-fonts', 'PlayfairDisplay-SemiBold.ttf'))
const readSplineSans = () =>
  readFile(join(process.cwd(), 'src/lib/og-fonts', 'SplineSans-SemiBold.ttf'))

/**
 * next/og's own bundled fallback face. Passing `fonts` to `ImageResponse` replaces its
 * default list, so without this a glyph outside the Latin-subset brand faces (arrows,
 * ≥/≤, Latin Extended-A) would make Satori fetch a Google font mid-render. Registered
 * last, it only fills glyphs the brand faces lack: the coverage `/api/og` had before.
 */
const readFallbackFont = () =>
  readFile(join(process.cwd(), 'node_modules/next/dist/compiled/@vercel/og', 'Geist-Regular.ttf'))

const FONTS = [
  ['Playfair Display', 600, readPlayfair],
  ['Spline Sans', 600, readSplineSans],
  ['Geist', 400, readFallbackFont],
] as const

let fonts: Promise<OgFont[]> | undefined

/**
 * Brand faces for Satori (`ImageResponse` `fonts`), D-11, plus next/og's Geist as the
 * last-resort fallback. Static TTFs read from disk once per instance (traced via
 * `outputFileTracingIncludes['/api/og']`). A failed read rejects and clears the cache:
 * a missing font fails the request instead of silently changing faces.
 * Phase 41 reuses this loader.
 */
export function loadOgFonts(): Promise<OgFont[]> {
  fonts ??= Promise.all(
    FONTS.map(async ([name, weight, read]) => ({
      name,
      data: await read(),
      weight,
      style: 'normal' as const,
    }))
  ).catch((error: unknown) => {
    fonts = undefined
    throw error
  })
  return fonts
}
