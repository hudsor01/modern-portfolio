import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

interface OgFont {
  name: string
  data: Buffer
  weight: 600
  style: 'normal'
}

const FILES = [
  ['Playfair Display', 'PlayfairDisplay-SemiBold.ttf'],
  ['Spline Sans', 'SplineSans-SemiBold.ttf'],
] as const

let fonts: Promise<OgFont[]> | undefined

/**
 * Brand faces for Satori (`ImageResponse` `fonts`), D-11. Static Latin-subset TTFs read
 * from disk once per instance (traced via `outputFileTracingIncludes['/api/og']`).
 * A failed read rejects and clears the cache: a missing font fails the request instead of
 * silently falling back to Satori's default face. Phase 41 reuses this loader.
 */
export function loadOgFonts(): Promise<OgFont[]> {
  fonts ??= Promise.all(
    FILES.map(async ([name, file]) => ({
      name,
      data: await readFile(join(process.cwd(), 'src/lib/og-fonts', file)),
      weight: 600 as const,
      style: 'normal' as const,
    }))
  ).catch((error: unknown) => {
    fonts = undefined
    throw error
  })
  return fonts
}
