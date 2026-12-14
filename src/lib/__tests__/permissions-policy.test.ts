// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')
const EXPECTED = 'camera=(), microphone=(), geolocation=()'

describe('Permissions-Policy single source (HDR-06)', () => {
  it('next.config.js sets exactly one Permissions-Policy, with the exact value', () => {
    const matches = [
      ...read('next.config.js').matchAll(/key:\s*'Permissions-Policy',\s*value:\s*'([^']*)'/g),
    ]
    expect(matches).toHaveLength(1)
    expect(matches[0]?.[1]).toBe(EXPECTED)
  })

  it('names no retired token in next.config.js or SECURITY.md', () => {
    for (const file of ['next.config.js', 'SECURITY.md']) {
      const text = read(file)
      expect(text, file).not.toContain('browsing-topics')
      expect(text, file).not.toContain('interest-cohort')
    }
  })

  it('SECURITY.md states the exact value', () => {
    expect(read('SECURITY.md')).toContain(`\`Permissions-Policy: ${EXPECTED}\``)
  })

  it('has no second setter in src/proxy.ts or vercel.json', () => {
    for (const file of ['src/proxy.ts', 'vercel.json']) {
      expect(read(file).toLowerCase(), file).not.toContain('permissions-policy')
    }
  })
})
