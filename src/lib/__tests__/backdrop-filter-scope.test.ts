// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tooltipStyles } from '@/lib/charts'
import { rel, stripComments, walk } from './source-scan'

/**
 * D-B1/D-B2: backdrop-filter is for the header only. It makes its element the
 * containing block for fixed descendants and costs a compositing layer, so cards,
 * hover badges, skeletons and Recharts tooltips (all opaque or hidden) never get one.
 *
 * B1: no `backdrop-*` utility, `backdrop-filter`, `backdropFilter` or
 *     `WebkitBackdropFilter` in src outside the allowlist.
 * B2: `tooltipStyles` has no `backdropFilter` key.
 * B3: globals.css has no backdrop rule.
 */

const ALLOWLIST: Array<{ file: string; token: string; reason: string }> = [
  {
    file: 'src/components/layout/navbar.tsx',
    token: 'backdrop-blur-sm',
    reason:
      'fixed header over scrolling content; its mobile menu child stays opaque (tools-hub + navbar tests)',
  },
]

const MESSAGE =
  'backdrop-filter is for the header only (D-B1). Add a file here only with a documented overlay and an opaque-panel spec.'

/** Every backdrop-related token in a source/CSS text (comments already stripped). */
const BACKDROP = /[\w-]*backdrop[\w-]*/gi

function backdropTokens(code: string): string[] {
  return code.match(BACKDROP) ?? []
}

/** Violations of one file: tokens not covered by the allowlist (each entry covers one use). */
function violations(file: string, code: string): string[] {
  const allowed = ALLOWLIST.filter((a) => a.file === file).map((a) => a.token)
  const found = backdropTokens(code)
  for (const token of allowed) {
    const at = found.indexOf(token)
    if (at !== -1) found.splice(at, 1)
  }
  return found
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

describe('backdrop-filter scope', () => {
  it('B1: only the allowlisted tokens exist in src', () => {
    const offenders: string[] = []
    for (const abs of walk('src')) {
      const file = rel(abs)
      const code = stripComments(readFileSync(abs, 'utf8'))
      for (const token of violations(file, code)) offenders.push(`${file}: ${token}`)
    }
    expect(offenders, MESSAGE).toEqual([])
  })

  it('allowlist entries are still present exactly once (staleness pin)', () => {
    for (const entry of ALLOWLIST) {
      const code = stripComments(readFileSync(join(process.cwd(), entry.file), 'utf8'))
      const count = backdropTokens(code).filter((t) => t === entry.token).length
      expect(count, `${entry.file} ${entry.reason}`).toBe(1)
      expect(entry.reason.length).toBeGreaterThan(0)
    }
  })

  it('B2: tooltipStyles has no backdropFilter', () => {
    expect(Object.keys(tooltipStyles), MESSAGE).not.toContain('backdropFilter')
  })

  it('B3: globals.css has no backdrop rule', () => {
    const css = stripCssComments(readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8'))
    expect(backdropTokens(css), MESSAGE).toEqual([])
  })

  describe('seeded negatives', () => {
    const other = 'src/components/ui/card.tsx'
    const negatives: Array<[string, string]> = [
      ['blur class outside the header', '<div className="bg-card/95 backdrop-blur-sm">x</div>'],
      ['variant-prefixed utility', '<div className="md:backdrop-blur-xs">x</div>'],
      ['inline style key', "<div style={{ backdropFilter: 'blur(4px)' }}>x</div>"],
      ['vendor-prefixed style key', "const s = { WebkitBackdropFilter: 'blur(2px)' }"],
      ['CSS rule', '.x { backdrop-filter: blur(4px); }'],
      ['arbitrary property', '<div className="[backdrop-filter:blur(4px)]">x</div>'],
    ]
    for (const [name, code] of negatives) {
      it(`flags ${name}`, () => {
        expect(violations(other, code).length).toBeGreaterThan(0)
      })
    }

    it('flags a second blur in the navbar (allowlist covers one use)', () => {
      const code =
        '<header className="backdrop-blur-sm"><i className="backdrop-blur-sm" /></header>'
      expect(violations('src/components/layout/navbar.tsx', code)).toEqual(['backdrop-blur-sm'])
    })
  })

  describe('positive controls', () => {
    it('blur-3xl is a filter, not a backdrop-filter', () => {
      expect(violations('src/components/ui/decorative-blob.tsx', 'className="blur-3xl"')).toEqual(
        []
      )
    })

    it('the navbar header string passes', () => {
      expect(
        violations('src/components/layout/navbar.tsx', 'className="bg-card/95 backdrop-blur-sm"')
      ).toEqual([])
    })
  })
})
