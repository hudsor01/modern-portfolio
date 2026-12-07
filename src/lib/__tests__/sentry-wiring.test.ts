// @vitest-environment node
// MON-01 guard. Hydration errors already reach Sentry because Next's
// onRecoverableError calls reportError, which Sentry's GlobalHandlers capture;
// the only filter is the project's inbound "hydration errors" filter in the
// dashboard. ChunkLoadErrors must stay visible too (MON-03).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { rel, stripComments, walk } from './source-scan'

const read = (file: string) => stripComments(readFileSync(join(process.cwd(), file), 'utf8'))

describe('Sentry wiring', () => {
  it('has no sentry.client.config.* file', () => {
    for (const ext of ['ts', 'tsx', 'js', 'mjs', 'cjs']) {
      expect(existsSync(join(process.cwd(), `sentry.client.config.${ext}`))).toBe(false)
    }
    const stray = walk('src').filter((f) => /(^|\/)sentry\.client\.config\./.test(rel(f)))
    expect(stray.map(rel)).toEqual([])
  })

  it('never uses reactErrorHandler', () => {
    const files = [
      'instrumentation-client.ts',
      'instrumentation.ts',
      'sentry.shared.ts',
      'sentry.server.config.ts',
      'sentry.edge.config.ts',
      'next.config.js',
      ...walk('src')
        .map(rel)
        .filter((p) => !p.includes('/__tests__/')),
    ]
    const offenders = files.filter((f) => read(f).includes('reactErrorHandler'))
    expect(offenders).toEqual([])
  })

  it('does not filter hydration or chunk errors in ignoreErrors', () => {
    const src = read('instrumentation-client.ts')
    expect(src.match(/Sentry\.init\(/g)).toHaveLength(1)
    const start = src.indexOf('ignoreErrors:')
    expect(start).toBeGreaterThan(-1)
    const block = src.slice(start, src.indexOf(']', start))
    for (const pattern of [/hydrat/i, /418/, /ChunkLoadError/, /chunk/i]) {
      expect(block).not.toMatch(pattern)
    }
  })
})
