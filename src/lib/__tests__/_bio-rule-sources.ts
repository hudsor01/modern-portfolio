import { createHash } from 'node:crypto'
import { diskFs, type Fs, resolveLocal } from './_import-graph'

/**
 * The site modules the n8n Parse AI Response node embeds as one bun-built
 * bundle (Phase 49 D-05): the bio rule and the plain-text step, plus every local
 * module they import. Shared by bio-rule-sync.test.ts and the local Phase 49
 * harness, so both hash the same bytes the same way.
 */
const BIO_RULE_ROOTS = ['src/lib/bio-boilerplate.ts', 'src/lib/blog-excerpt.ts'] as const

const LOCAL_FROM = /^\s*(?:import|export)\b[^'"]*?\bfrom\s*'([^']+)'/gm

/** The roots and their local imports, transitively, sorted. */
export function bioRuleFiles(fs: Fs = diskFs): string[] {
  const files = new Set<string>()
  const visit = (file: string): void => {
    if (files.has(file)) return
    files.add(file)
    for (const [, specifier] of fs.read(file).matchAll(LOCAL_FROM)) {
      const next = resolveLocal(file, specifier as string, fs)
      if (next) visit(next)
    }
  }
  for (const root of BIO_RULE_ROOTS) visit(root)
  return [...files].sort()
}

/** sha256 over each file's path and its text with CRLF read as LF. */
export function bioRuleSourcesHash(fs: Fs = diskFs): string {
  const hash = createHash('sha256')
  for (const file of bioRuleFiles(fs)) {
    hash.update(`${file}\0${fs.read(file).replace(/\r\n/g, '\n')}\0`)
  }
  return hash.digest('hex')
}
