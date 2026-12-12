import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

let headshot: Promise<string> | undefined

/**
 * The headshot as a `data:image/jpeg;base64,` URI for the `/api/og` card (a Buffer `src`
 * throws in @vercel/og). Same literal-path rule as og-fonts.ts: the path pieces are string
 * literals so Turbopack traces exactly this one file; a variable path would trace the
 * whole project, public/ and src/ included (#294). Traced via
 * `outputFileTracingIncludes['/api/og']`. Read once per instance; a failed read rejects and
 * clears the cache, so a missing file fails the request instead of silently dropping the photo.
 */
export function loadOgHeadshot(): Promise<string> {
  headshot ??= readFile(join(process.cwd(), 'public/images', 'richard.jpg'))
    .then((bytes) => `data:image/jpeg;base64,${bytes.toString('base64')}`)
    .catch((error: unknown) => {
      headshot = undefined
      throw error
    })
  return headshot
}
