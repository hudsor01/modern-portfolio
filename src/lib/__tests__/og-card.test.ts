import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OG_CARD_BACKGROUND } from '../og-card'
import { palette } from '../palette'
import { HEX_LITERAL, matchesIn } from './source-scan'

describe('OG card ground colour', () => {
  it('uses the page background token', () => {
    expect(OG_CARD_BACKGROUND).toBe(palette.background)
  })

  it('is the only source of the colour in the og route and ImageWithFallback code', () => {
    for (const file of ['src/app/api/og/route.tsx', 'src/components/ui/image-with-fallback.tsx']) {
      const src = readFileSync(join(process.cwd(), file), 'utf8')
      expect(src, file).toContain('OG_CARD_BACKGROUND')
    }
    const fallback = readFileSync(
      join(process.cwd(), 'src/components/ui/image-with-fallback.tsx'),
      'utf8'
    )
    expect(matchesIn(fallback, HEX_LITERAL)).toEqual([])
  })
})
