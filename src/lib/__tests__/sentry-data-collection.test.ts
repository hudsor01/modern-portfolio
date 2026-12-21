// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveDataCollection, serverRuntimeSentryOptions } from '../../../sentry.shared'
import { scannedSources, stripComments } from './source-scan'

const read = (file: string) => stripComments(readFileSync(join(process.cwd(), file), 'utf8'))

const IDENTIFYING_KEYS = ['forwarded', '-ip', 'remote-', 'via', '-user']

// Every dataCollection option in @sentry/nextjs 11.28.0 (ExhaustiveDataCollection), by key.
const OFF_KEYS = ['userInfo', 'cookies', 'databaseQueryData', 'queues', 'stackFrameVariables']
const DENY_KEYS = ['urlQueryParams']
const PAIRED_OFF = {
  genAI: ['inputs', 'outputs'],
  mcp: ['inputs', 'outputs'],
  graphQL: ['document', 'variables'],
}

const ROOT_FILES = [
  'instrumentation-client.ts',
  'sentry.shared.ts',
  'sentry.server.config.ts',
  'sentry.edge.config.ts',
  'next.config.js',
]

const inD08Scope = (path: string): boolean =>
  ROOT_FILES.includes(path) ||
  (path.startsWith('src/') && !/(?:__tests__\/|\.test\.tsx?$)/.test(path))

const dataCollectionSetters = (files: Array<{ path: string; source: string }>): string[] =>
  files
    .filter((f) => inD08Scope(f.path))
    .filter((f) => /(?<![\w$.])dataCollection\s*:/.test(stripComments(f.source)))
    .map((f) => f.path)
    .sort()

const productionFiles = () => [
  ...scannedSources(['src']),
  ...ROOT_FILES.map((path) => ({ path, source: readFileSync(join(process.cwd(), path), 'utf8') })),
]

describe('resolveDataCollection baseline', () => {
  it('is the 12-key restrictive table when the flag is unset or not "true"', () => {
    for (const flag of [undefined, 'false', '']) {
      const dc = resolveDataCollection(flag) as Record<string, unknown>
      expect(Object.keys(dc)).toHaveLength(12)
      for (const key of OFF_KEYS) expect(dc[key]).toBe(false)
      for (const key of DENY_KEYS) expect(dc[key]).toEqual({ deny: IDENTIFYING_KEYS })
      for (const [key, subs] of Object.entries(PAIRED_OFF)) {
        expect(dc[key]).toEqual(Object.fromEntries(subs.map((sub) => [sub, false])))
      }
      expect(dc.httpHeaders).toEqual({
        request: { deny: IDENTIFYING_KEYS },
        response: { deny: IDENTIFYING_KEYS },
      })
      expect(dc.httpBodies).toEqual([])
      expect(dc.frameContextLines).toBe(5)
    }
  })

  it('returns undefined (the SDK default) for "true"', () => {
    expect(resolveDataCollection('true')).toBeUndefined()
  })

  it('is exhaustive by type: the literal ends in satisfies ExhaustiveDataCollection', () => {
    const shared = read('sentry.shared.ts')
    expect(shared).toMatch(
      /import type \{[^}]*\bExhaustiveDataCollection\b[^}]*\} from '@sentry\/nextjs'/
    )
    expect(shared).toMatch(/\}\s*satisfies ExhaustiveDataCollection\s*\)/)
  })
})

describe('all three runtimes share the one baseline (D-08)', () => {
  it('server and edge options carry resolveDataCollection(SENTRY_SEND_DEFAULT_PII)', () => {
    expect(process.env.SENTRY_SEND_DEFAULT_PII).toBeUndefined()
    expect(serverRuntimeSentryOptions().dataCollection).toEqual(
      resolveDataCollection(process.env.SENTRY_SEND_DEFAULT_PII)
    )
  })

  it('the browser entry sets dataCollection exactly once, through the resolver', () => {
    const client = read('instrumentation-client.ts')
    expect(client.match(/dataCollection\s*:/g)).toHaveLength(1)
    expect(client).toContain(
      'dataCollection: resolveDataCollection(process.env.NEXT_PUBLIC_SENTRY_SEND_DEFAULT_PII)'
    )
  })

  it('server and edge configs spread serverRuntimeSentryOptions() and set no dataCollection', () => {
    for (const file of ['sentry.server.config.ts', 'sentry.edge.config.ts']) {
      const source = read(file)
      expect(source).toContain('...serverRuntimeSentryOptions()')
      expect(source).not.toContain('dataCollection')
    }
  })

  it('sentry.shared.ts sets dataCollection once, inside serverRuntimeSentryOptions', () => {
    const shared = read('sentry.shared.ts')
    expect(shared.match(/dataCollection\s*:/g)).toHaveLength(1)
    const after = shared.slice(shared.indexOf('export const serverRuntimeSentryOptions'))
    expect(after).toContain(
      'dataCollection: resolveDataCollection(process.env.SENTRY_SEND_DEFAULT_PII)'
    )
  })

  it('no other production module sets dataCollection', () => {
    expect(dataCollectionSetters(productionFiles())).toEqual([
      'instrumentation-client.ts',
      'sentry.shared.ts',
    ])
  })

  it('negative control: an injected production setter is found, an injected test file is out of scope', () => {
    const real = productionFiles()
    const injected = {
      path: 'src/lib/injected.ts',
      source: 'export const o = { dataCollection: {} }',
    }
    expect(dataCollectionSetters([...real, injected])).toEqual(
      ['instrumentation-client.ts', 'src/lib/injected.ts', 'sentry.shared.ts'].sort()
    )
    const testFile = {
      path: 'src/lib/__tests__/injected.test.ts',
      source: "const needle = 'dataCollection: resolveDataCollection('",
    }
    expect(dataCollectionSetters([...real, testFile])).toEqual([
      'instrumentation-client.ts',
      'sentry.shared.ts',
    ])
  })
})
