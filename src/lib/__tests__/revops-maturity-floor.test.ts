import { describe, expect, it } from 'vitest'
import {
  levelForScore,
  PILLARS,
  QUESTIONS,
  scoreMaturity,
  TIERS,
  type PillarId,
} from '@/lib/revops-maturity'

/**
 * TOOL-03 / D-02: over every reachable all-pillars-answered profile, a shown blurb
 * never carries a clause that belongs to a pillar scoring below the Ad-hoc band.
 * The claim table and oracle below are written from the UI-SPEC, independent of the lib.
 */

const FLOOR_MAX = TIERS[0]!.max
const IDS: readonly PillarId[] = PILLARS.map((p) => p.id)
const LABEL = Object.fromEntries(PILLARS.map((p) => [p.id, p.label])) as Record<PillarId, string>

interface Claim {
  pillars: readonly PillarId[]
  text: string
}

const EMERGING: Claim[] = [
  { pillars: ['process'], text: 'Some process exists but it is inconsistent' },
  { pillars: ['data'], text: 'Data is partial' },
  { pillars: ['technology'], text: 'Tools are partial' },
  { pillars: ['alignment'], text: 'Teams still argue about the numbers' },
]
const DEFINED: Claim[] = [
  { pillars: ['process'], text: 'Core motions are documented and mostly followed' },
  { pillars: ['data'], text: 'You have a working source of truth' },
]
const MANAGED_DATA: Claim = { pillars: ['data'], text: 'You measure what matters and act on it' }
const GROUP: readonly PillarId[] = ['process', 'data', 'technology']

function list(labels: string[], oxford: boolean): string {
  if (labels.length === 1) return labels[0]!
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`
  return `${labels.slice(0, -1).join(', ')}${oxford ? ',' : ''} and ${labels[labels.length - 1]}`
}

function claimsFor(level: number, floor: readonly PillarId[]): string[] {
  const ok = (c: Claim) => c.pillars.every((p) => !floor.includes(p))
  if (level === 2) return EMERGING.filter(ok).map((c) => c.text)
  if (level === 3) return DEFINED.filter(ok).map((c) => c.text)
  const out: string[] = []
  const kept = GROUP.filter((p) => !floor.includes(p))
  if (kept.length >= 2) {
    out.push(
      `${list(
        kept.map((p) => LABEL[p]),
        kept.length === 3
      )} reinforce each other`
    )
  }
  if (ok(MANAGED_DATA)) out.push(MANAGED_DATA.text)
  return out
}

function oracle(level: number, floor: readonly PillarId[]): string {
  const labels = IDS.filter((p) => floor.includes(p)).map((p) => LABEL[p])
  const one = labels.length === 1
  const naming = `${list(labels, false)} ${one ? 'is' : 'are'} still Ad-hoc, and that caps everything built on ${one ? 'it' : 'them'}.`
  const kept = claimsFor(level, floor)
  return kept.length === 0 ? naming : `${kept.join('. ')}, but ${naming}`
}

/** Answers for one pillar: k answers summing to s (as even as possible). */
function pillarAnswers(pillar: PillarId, k: number, s: number): Record<string, number> {
  const base = Math.floor(s / k)
  const extra = s - base * k
  const ids = QUESTIONS.filter((q) => q.pillar === pillar)
    .slice(0, k)
    .map((q) => q.id)
  return Object.fromEntries(ids.map((id, i) => [id, i < extra ? base + 1 : base]))
}

const REPS: Array<{ mean: number; k: number; s: number }> = []
{
  const seen = new Set<number>()
  for (let k = 1; k <= 4; k++) {
    for (let s = k; s <= 5 * k; s++) {
      const mean = s / k
      const key = Math.round(mean * 1e9)
      if (seen.has(key)) continue
      seen.add(key)
      REPS.push({ mean, k, s })
    }
  }
}

function subsets(n: number): PillarId[][] {
  const out: PillarId[][] = []
  for (let mask = 0; mask < 1 << n; mask++) out.push(IDS.filter((_, i) => mask & (1 << i)))
  return out
}

describe('floor-pillar blurb sweep (TOOL-03, D-02)', () => {
  it('covers 25 representative pillar means', () => {
    expect(REPS).toHaveLength(25)
  })

  it('never shows a clause belonging to a floor pillar, over every reachable profile', () => {
    const reachable = new Set<string>()
    let profiles = 0
    for (const a of REPS) {
      for (const b of REPS) {
        for (const c of REPS) {
          for (const d of REPS) {
            const reps = [a, b, c, d]
            const answers = Object.assign(
              {},
              ...IDS.map((id, i) => pillarAnswers(id, reps[i]!.k, reps[i]!.s))
            )
            const r = scoreMaturity(answers)
            profiles++
            const floor = IDS.filter((_, i) => reps[i]!.mean < FLOOR_MAX)
            expect(r.everyPillarAnswered).toBe(true)
            expect(r.level).toBe(levelForScore(r.overallScore))
            if (floor.length === 0 || r.level === TIERS[0]!.level || r.level === TIERS[4]!.level) {
              expect(r.blurb).toBe(TIERS[r.level - 1]!.blurb)
              continue
            }
            reachable.add(`${r.level}:${floor.join(',')}`)
            expect(r.blurb).toBe(oracle(r.level, floor))
            for (const f of floor) {
              for (const claim of [...EMERGING, ...DEFINED, MANAGED_DATA]) {
                if (claim.pillars.includes(f) && r.level === levelOfClaim(claim)) {
                  expect(r.blurb).not.toContain(claim.text)
                }
              }
              if (r.level === 4) {
                const head = r.blurb.split(' reinforce each other')[0]!
                if (r.blurb.includes(' reinforce each other') && GROUP.includes(f)) {
                  expect(head).not.toContain(LABEL[f])
                }
              }
            }
          }
        }
      }
    }
    expect(profiles).toBe(25 ** 4)

    const expected = new Set<string>()
    const add = (level: number, max: number) => {
      for (const s of subsets(IDS.length)) {
        if (s.length >= 1 && s.length <= max) expected.add(`${level}:${s.join(',')}`)
      }
    }
    add(2, 3)
    add(3, 2)
    add(4, 1)
    expect([...reachable].sort()).toEqual([...expected].sort())
    // 390,625 profiles: ~3 s alone, so the 5 s default times out when the whole suite runs in parallel.
  }, 30_000)
})

function levelOfClaim(claim: Claim): number {
  if (EMERGING.includes(claim)) return 2
  if (DEFINED.includes(claim)) return 3
  return 4
}
