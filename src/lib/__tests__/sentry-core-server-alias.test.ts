// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as shim from '@/lib/sentry-core-server-browser'

const root = process.cwd()
const read = (rel: string) => readFileSync(join(root, rel), 'utf8')
const SERVER_ENTRY = '@sentry/core/server'
const SHIM = './src/lib/sentry-core-server-browser.ts'
/** Sentry packages a browser build can load besides @sentry/nextjs itself. */
const BROWSER_PACKAGES = [
  'browser',
  'browser-utils',
  'react',
  'replay',
  'replay-canvas',
  'feedback',
]

const IMPORT =
  /(?:^|\n)(?:import|export)\s+(?:\{([^}]*)\}|\*(?:\s+as\s+\w+)?)\s*from\s*"([^"]+)"|(?:^|\n)import\s*"([^"]+)"/g

/** Names every module reachable from the browser entry of @sentry/nextjs imports from `@sentry/core/server`. */
function serverEntryImports(): { names: Set<string>; importers: string[] } {
  const base = join(root, 'node_modules/@sentry/nextjs/build/esm')
  const queue = [join(base, 'index.client.js')]
  const seen = new Set<string>()
  const names = new Set<string>()
  const importers: string[] = []
  for (let file = queue.shift(); file; file = queue.shift()) {
    if (seen.has(file)) continue
    seen.add(file)
    for (const m of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const specifier = m[2] ?? m[3] ?? ''
      if (specifier.startsWith('.')) queue.push(resolve(dirname(file), specifier))
      if (specifier !== SERVER_ENTRY) continue
      importers.push(file.slice(base.length + 1))
      // A namespace or bare import of the server entry cannot be checked by name: fail on it.
      for (const part of (m[1] ?? '*').split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0]
        if (name) names.add(name)
      }
    }
  }
  return { names, importers }
}

describe('browser alias for @sentry/core/server', () => {
  it('next.config.js aliases it for the browser only, to the shim', () => {
    const config = read('next.config.js')
    expect(config).toContain(`'${SERVER_ENTRY}': { browser: '${SHIM}' }`)
    expect(config.split(`'${SERVER_ENTRY}':`)).toHaveLength(2)
    expect(existsSync(join(root, SHIM))).toBe(true)
  })

  it('the shim exports every name the browser graph of @sentry/nextjs imports from it', () => {
    const { names, importers } = serverEntryImports()
    expect(importers).toEqual(['common/utils/responseEnd.js'])
    expect([...names].sort()).toEqual(Object.keys(shim).sort())
    expect([...names]).toEqual(['vercelWaitUntil'])
  })

  it('no other browser Sentry package imports the server entry', () => {
    for (const pkg of BROWSER_PACKAGES) {
      const dir = join(root, 'node_modules/@sentry', pkg, 'build')
      if (!existsSync(dir)) continue
      const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) =>
        f.endsWith('.js')
      )
      expect(files.length, pkg).toBeGreaterThan(0)
      for (const file of files) {
        expect(readFileSync(join(dir, file), 'utf8'), `${pkg}/${file}`).not.toContain(SERVER_ENTRY)
      }
    }
  })

  it('the real vercelWaitUntil still returns at once outside the edge runtime, like the shim', () => {
    const real = read('node_modules/@sentry/core/build/esm/server.js')
    expect(real).toMatch(
      /function vercelWaitUntil\(task\) \{\s*if \(typeof EdgeRuntime !== "string"\) return;/
    )
    expect(shim.vercelWaitUntil(Promise.resolve())).toBeUndefined()
  })
})
