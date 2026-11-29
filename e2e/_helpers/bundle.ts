import { fileURLToPath } from 'node:url'
import { build } from 'vite'

/** One build per worker process: every test in the worker reuses the same script. */
const cache = new Map<string, Promise<string>>()

/**
 * Bundles `entry` (a path relative to this directory) into one IIFE script that
 * defines `globalThis[name]`, for `page.addScriptTag({ content })`. Uses Vite's
 * build API (Vite is already a declared devDependency, for Vitest), with no config
 * file, no minification and nothing written to disk. Cached per worker by entry and
 * name; a failed build is not cached.
 */
export function bundleForBrowser(entry: string, name: string): Promise<string> {
  const key = `${entry}\0${name}`
  let pending = cache.get(key)
  if (!pending) {
    pending = buildIife(entry, name)
    pending.catch(() => cache.delete(key))
    cache.set(key, pending)
  }
  return pending
}

async function buildIife(entry: string, name: string): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      emptyOutDir: false,
      lib: {
        entry: fileURLToPath(new URL(entry, import.meta.url)),
        formats: ['iife'],
        name,
        fileName: () => `${name}.js`,
      },
    },
  })
  const outputs = Array.isArray(result) ? result : [result]
  for (const out of outputs) {
    if ('output' in out) {
      const chunk = out.output.find((o) => o.type === 'chunk')
      if (chunk && chunk.type === 'chunk') return chunk.code
    }
  }
  throw new Error(`bundleForBrowser: no chunk produced for ${entry}`)
}
