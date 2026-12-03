import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

/**
 * Plumbing shared by the import-graph guards (no-client-drizzle, no-server-jsdom):
 * a file system seam, the non-test source walk, local specifier resolution and the
 * parent-chain printer. Each guard keeps its own specifier scanner, forbidden list,
 * roots and boundary rules.
 */

const ROOT = process.cwd()

export const SCANNED = /\.(?:ts|tsx|js|mjs|cjs)$/

const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.mjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
]

export interface Fs {
  read(path: string): string
  isFile(path: string): boolean
}

export const diskFs: Fs = {
  read: (path) => readFileSync(join(ROOT, path), 'utf8'),
  isFile: (path) => existsSync(join(ROOT, path)) && statSync(join(ROOT, path)).isFile(),
}

const isTest = (path: string) => /(?:^|\/)__tests__\//.test(path) || /\.test\.tsx?$/.test(path)

/** Every non-test .ts/.tsx file under `dir`, repo-relative. */
export function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = `${dir}/${name}`
    if (statSync(join(ROOT, path)).isDirectory())
      return name === '__tests__' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(name) && !isTest(path) ? [path] : []
  })
}

/** Repo-relative path of a local specifier, or null for a package. Throws if it does not resolve. */
export function resolveLocal(from: string, specifier: string, fs: Fs): string | null {
  let base: string
  if (specifier.startsWith('@/')) base = `src/${specifier.slice(2)}`
  else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    base = relative(ROOT, join(ROOT, dirname(from), specifier))
  } else return null
  for (const suffix of RESOLVE_SUFFIXES) if (fs.isFile(base + suffix)) return base + suffix
  throw new Error(`${from}: cannot resolve '${specifier}'`)
}

/** An in-memory file system over a path -> source record. */
export function memoryFs(files: Record<string, string>): Fs {
  return {
    read: (path) => {
      const source = files[path]
      if (source === undefined) throw new Error(`no file ${path}`)
      return source
    },
    isFile: (path) => path in files,
  }
}

/** `root -> … -> path`, following the parent links a breadth-first walk recorded. */
export function chainTo(parent: ReadonlyMap<string, string | null>, path: string): string {
  const up = parent.get(path)
  return up ? `${chainTo(parent, up)} -> ${path}` : path
}
