import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()

/** The `scripts` entry for `name` in package.json. */
export function packageScript(name: string): string | undefined {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }
  return pkg.scripts[name]
}

/** Every `run:` command of the CI `build` job, in step order ([] when there is no build job). */
export function buildJobRuns(): string[] {
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')
  const start = ci.indexOf('\n  build:\n')
  if (start < 0) return []
  const next = ci.slice(start + 1).search(/\n {2}[\w-]+:\n/)
  const job = next < 0 ? ci.slice(start) : ci.slice(start, start + 1 + next)
  return [...job.matchAll(/^\s+run: (.+)$/gm)].map((m) => (m[1] as string).trim())
}
