// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stripComments } from './source-scan'

const config = stripComments(readFileSync(join(process.cwd(), 'next.config.js'), 'utf8'))

describe('next.config.js keeps CLAUDE.md the only agent-rules file', () => {
  it('sets agentRules: false exactly once', () => {
    expect([...config.matchAll(/^\s*agentRules:\s*false,/gm)]).toHaveLength(1)
  })

  it('sets experimental.agentUpgrade: false exactly once, inside the experimental object', () => {
    const matches = [...config.matchAll(/^\s*agentUpgrade:\s*false,/gm)]
    expect(matches).toHaveLength(1)
    const start = config.indexOf('experimental: {')
    expect(start).toBeGreaterThan(-1)
    const at = matches[0]?.index ?? -1
    expect(at).toBeGreaterThan(start)
    // No closing brace between the opening of `experimental` and the option.
    expect(config.slice(start + 'experimental: {'.length, at)).not.toContain('}')
  })
})
