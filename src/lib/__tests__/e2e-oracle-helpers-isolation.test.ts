// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Unit tests import the e2e oracles (`e2e/_helpers/quarters.ts`, `months.ts`) to prove the
 * app and the independent oracle agree. That only works while the helpers are pure: any
 * Playwright, src or node import added to them would break the unit run (or, for src,
 * make the oracle no longer independent).
 */
const HELPERS = { 'months.ts': ['./quarters'], 'quarters.ts': [] as string[] }

function specifiers(source: string): string[] {
  const found: string[] = []
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[^'"()]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bexport\s+(?:type\s+)?[^'"()]*?\s+from\s+['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const re of patterns) for (const m of source.matchAll(re)) found.push(m[1] ?? '')
  return found.sort()
}

describe('e2e oracle helpers stay import-free', () => {
  it.each(Object.entries(HELPERS))('%s imports only its sibling oracle', (file, allowed) => {
    const source = readFileSync(join(process.cwd(), 'e2e/_helpers', file), 'utf8')
    expect(specifiers(source)).toEqual([...allowed].sort())
  })

  it('the scanner sees playwright, src, alias and node imports', () => {
    const bad = `import { test } from '@playwright/test'\nimport x from '@/lib/a'\nimport fs from 'node:fs'\nconst y = require('../../src/a')\nexport * from './z'\nawait import('q')`
    expect(specifiers(bad)).toEqual(
      ['../../src/a', './z', '@/lib/a', '@playwright/test', 'node:fs', 'q'].sort()
    )
  })
})
