// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  jsxAttributes,
  openingTags,
  rel,
  stripComments,
  walk,
} from '../../../lib/__tests__/source-scan'

/**
 * Guard for DUP-06: every project tab table renders through the shared `DataTable`
 * (src/components/projects/shared/data-table.tsx), which owns the scroll wrapper, the
 * header row and the row markup. A raw `<table>` anywhere else in src/app or
 * src/components fails, and the adopters are pinned with their `ruled` flag: the ruled
 * tables draw row borders plus the ad-hoc row hover, the CLV and multi-channel tables
 * render bare rows. Dropping or adding `ruled` on one table changes that page's DOM.
 */
const DATA_TABLE = 'src/components/projects/shared/data-table.tsx'
const P = 'src/app/projects'

const ADOPTERS: Record<string, boolean[]> = {
  [`${P}/cac-unit-economics/_components/ChannelsTab.tsx`]: [true],
  [`${P}/commission-optimization/_components/IncentivesTab.tsx`]: [true],
  [`${P}/commission-optimization/_components/TiersTab.tsx`]: [true],
  [`${P}/customer-lifetime-value/_components/SegmentsTab.tsx`]: [false],
  [`${P}/multi-channel-attribution/_components/ChannelsTab.tsx`]: [false],
  [`${P}/multi-channel-attribution/_components/ModelsTab.tsx`]: [false],
  [`${P}/partner-performance/_components/TiersTab.tsx`]: [true],
}

const sources = ['src/app', 'src/components'].flatMap((root) =>
  walk(root)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => ({ file: rel(f), code: stripComments(readFileSync(f, 'utf8')) }))
)

/** `ruled` flag of every `<DataTable>` in a source, in order. */
function ruledFlags(code: string): boolean[] {
  return openingTags(code, 'DataTable').map((tag) => {
    const ruled = jsxAttributes(tag).get('ruled')
    if (ruled === undefined) return false
    if (ruled === 'true' || ruled === '{true}') return true
    throw new Error(`ruled must be a bare flag, got ${ruled}`)
  })
}

describe('project tables', () => {
  it('finds the sources', () => {
    expect(sources.length).toBeGreaterThan(100)
  })

  it('only DataTable renders a <table>', () => {
    const raw = sources.filter((s) => openingTags(s.code, 'table').length > 0).map((s) => s.file)
    expect(raw).toEqual([DATA_TABLE])
  })

  it('the DataTable adopters and their ruled flags are pinned', () => {
    const found = Object.fromEntries(
      sources
        .filter((s) => openingTags(s.code, 'DataTable').length > 0)
        .map((s) => [s.file, ruledFlags(s.code)])
    )
    expect(found).toEqual(ADOPTERS)
  })

  it('DataTable keeps the header cell and ruled row class strings', () => {
    const code = readFileSync(DATA_TABLE, 'utf8')
    expect(code).toContain('"text-left py-3 px-4 font-semibold"')
    expect(code).toContain("'border-b border-border hover:bg-muted/50 transition-colors'")
    expect(code).toContain("className={ruled ? 'border-b border-border' : undefined}")
  })

  it('the detector reads a bare ruled flag and rejects an expression', () => {
    expect(ruledFlags('<DataTable headers={[]} rows={r} ruled>')).toEqual([true])
    expect(ruledFlags('<DataTable headers={[]} rows={r}>')).toEqual([false])
    expect(() => ruledFlags('<DataTable rows={r} ruled={wide}>')).toThrow()
  })
})
