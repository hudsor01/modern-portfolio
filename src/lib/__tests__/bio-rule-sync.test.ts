// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { bioRuleFiles, bioRuleSourcesHash } from './_bio-rule-sources'
import { diskFs, memoryFs } from './_import-graph'

/**
 * Phase 49 D-07(3): the n8n Parse AI Response node runs a bun-built bundle of
 * these files, so a change here leaves the node on the old rule until it is
 * rebuilt. PINNED is the hash of the sources of the node bundle built for
 * publish (the Phase 49 harness); it says nothing about which bundle the live
 * node runs until that publish is recorded.
 */
const PINNED = '8578383f34862a32d9c2236cfa5471f07778affed242908ad5fba5237d68d9cf'

const resync = (actual: string) =>
  `The bio rule sources changed (${bioRuleFiles().join(', ')}). Rebuild the n8n node's bundle, ` +
  'run the Phase 49 harness until it passes (corpus, live SEO cells, full bodies), publish the ' +
  `node, then set PINNED to ${actual}. If the harness finds the rebuilt bundle byte-identical ` +
  'to the published one, update PINNED only.'

describe('n8n bio rule tripwire', () => {
  it('the bio rule sources match the bundle the harness built for publish', () => {
    const actual = bioRuleSourcesHash()
    expect(actual, resync(actual)).toBe(PINNED)
  })

  it('hashes the whole import closure of the rule', () => {
    expect(bioRuleFiles()).toEqual([
      'src/lib/bio-boilerplate.ts',
      'src/lib/blog-excerpt.ts',
      'src/lib/inline-emphasis.ts',
      'src/lib/sentence-boundary.ts',
      'src/lib/text-entities.ts',
    ])
  })

  it('moves with any byte of a closure file but not with CRLF line endings', () => {
    const files = Object.fromEntries(bioRuleFiles().map((file) => [file, diskFs.read(file)]))
    const base = bioRuleSourcesHash(memoryFs(files))
    const edited = { ...files, 'src/lib/text-entities.ts': `${files['src/lib/text-entities.ts']} ` }
    const crlf = Object.fromEntries(
      Object.entries(files).map(([file, text]) => [file, text.replace(/\n/g, '\r\n')])
    )
    expect(bioRuleSourcesHash(memoryFs(edited))).not.toBe(base)
    expect(bioRuleSourcesHash(memoryFs(crlf))).toBe(base)
  })
})
