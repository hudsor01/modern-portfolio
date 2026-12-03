// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * `ci-ok` is the one check the `protection` ruleset requires on main. GitHub counts a
 * skipped required job as passing, and `e2e-report` exits 0 even when e2e shards fail, so
 * the gate is a final `always()` job that needs every other job and demands `success`
 * from each. These pin that wiring: a job added to ci.yml but left out of `needs`, a lost
 * `always()`, or a weakened result check would let a red CI merge.
 */

const CI = readFileSync(join(process.cwd(), '.github/workflows/ci.yml'), 'utf8')

function jobIds(yaml: string): string[] {
  const jobs = yaml.slice(yaml.indexOf('\njobs:\n'))
  return [...jobs.matchAll(/^ {2}([\w-]+):\n/gm)].map((m) => m[1] as string)
}

function jobBlock(yaml: string, id: string): string {
  const start = yaml.indexOf(`\n  ${id}:\n`)
  if (start < 0) return ''
  const rest = yaml.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

/** Reasons `ci-ok` would not gate every job; empty when it does. */
function ciOkProblems(yaml: string): string[] {
  const block = jobBlock(yaml, 'ci-ok')
  if (!block) return ['no ci-ok job']
  const problems: string[] = []
  const ids = jobIds(yaml)
  if (ids.at(-1) !== 'ci-ok') problems.push('ci-ok is not the last job')
  const needs = /^ {4}needs: \[([^\]]*)\]/m.exec(block)?.[1]
  const needed = (needs ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const expected = ids.filter((id) => id !== 'setup' && id !== 'ci-ok')
  for (const id of expected) if (!needed.includes(id)) problems.push(`ci-ok does not need ${id}`)
  for (const id of needed) if (!expected.includes(id)) problems.push(`ci-ok needs unknown ${id}`)
  if (!/^ {4}if: \$\{\{ always\(\) \}\}$/m.test(block)) problems.push('ci-ok lacks if: always()')
  if (!/NEEDS: \$\{\{ toJSON\(needs\) \}\}/.test(block))
    problems.push('ci-ok does not read toJSON(needs)')
  if (!/jq -e 'all\(\.\[\]; \.result == "success"\)'/.test(block)) {
    problems.push('ci-ok does not require every result to be success')
  }
  return problems
}

describe('ci-ok aggregate job', () => {
  it('gates every CI job except setup, always, on success', () => {
    expect(ciOkProblems(CI)).toEqual([])
  })

  it('needs exactly the eight gating jobs today', () => {
    expect(jobIds(CI)).toEqual([
      'setup',
      'audit',
      'secrets',
      'quality',
      'test',
      'fallow',
      'build',
      'e2e',
      'e2e-report',
      'ci-ok',
    ])
  })

  it('reports a ci-ok that drops a job from needs', () => {
    const broken = CI.replace(', e2e-report]', ']')
    expect(ciOkProblems(broken)).toEqual(['ci-ok does not need e2e-report'])
  })

  it('reports a ci-ok that lost always()', () => {
    const broken = CI.replace(`if: \${{ always() }}`, `if: \${{ success() }}`)
    expect(ciOkProblems(broken)).toEqual(['ci-ok lacks if: always()'])
  })

  it('reports a ci-ok that only checks for failure', () => {
    const broken = CI.replace(
      `jq -e 'all(.[]; .result == "success")'`,
      `jq -e 'any(.[]; .result == "failure") | not'`
    )
    expect(ciOkProblems(broken)).toEqual(['ci-ok does not require every result to be success'])
  })

  it('reports a new job that ci-ok does not need', () => {
    const broken = CI.replace(
      '\n  ci-ok:\n',
      '\n  extra:\n    runs-on: ubuntu-latest\n\n  ci-ok:\n'
    )
    expect(ciOkProblems(broken)).toEqual(['ci-ok does not need extra'])
  })
})
