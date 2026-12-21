import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Vercel restores node_modules from the previous deployment's build cache and
// then runs an incremental `bun install`. On 2026-12-21 that left
// `@react-email/render` 2.3.2 without its nested `entities` 4.5.0 (the lock
// still listed it), and the preview build failed with
// "Can't resolve 'entities/lib/decode.js'". A clean install each build matches
// what CI does and removes the stale-tree case.
describe('vercel.json installCommand', () => {
  const config = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as {
    installCommand?: string
    buildCommand?: string
  }

  it('removes the cached node_modules before installing', () => {
    expect(config.installCommand).toBe('rm -rf node_modules && bun install')
  })

  it('keeps the Node-side build command', () => {
    expect(config.buildCommand).toBe('bun run build')
  })
})
