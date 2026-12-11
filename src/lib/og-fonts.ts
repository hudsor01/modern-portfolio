import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

interface OgFont {
  name: string
  data: Buffer
  weight: 400 | 600
  style: 'normal'
}

/**
 * next/og's own bundled fallback face. Passing `fonts` to `ImageResponse` replaces its
 * default list, so without this a glyph outside the Latin-subset brand faces (arrows,
 * ≥/≤, Latin Extended-A) would make Satori fetch a Google font mid-render. Registered
 * last, it only fills glyphs the brand faces lack: the coverage `/api/og` had before.
 */
const OG_FALLBACK_FONT_PATH = 'node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf'

const FILES = [
  ['Playfair Display', 'src/lib/og-fonts/PlayfairDisplay-SemiBold.ttf', 600],
  ['Spline Sans', 'src/lib/og-fonts/SplineSans-SemiBold.ttf', 600],
  ['Geist', OG_FALLBACK_FONT_PATH, 400],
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
    FILES.map(async ([name, file, weight]) => ({
      name,
      data: await readFile(join(process.cwd(), file)),
      weight,
      style: 'normal' as const,
    }))
  ).catch((error: unknown) => {
    fonts = undefined
    throw error
  })
  return fonts
}
