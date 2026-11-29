import { fileURLToPath } from 'node:url'
import { build } from 'vite'

/**
 * Bundles `entry` (a path relative to this directory) into one IIFE script that
 * defines `globalThis[name]`, for `page.addScriptTag({ content })`. Uses Vite's
 * build API (Vite is already a declared devDependency, for Vitest), with no config
 * file, no minification and nothing written to disk.
 */
export async function bundleForBrowser(entry: string, name: string): Promise<string> {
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
