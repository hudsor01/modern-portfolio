// @vitest-environment node
/**
 * Satori (next/og), email clients and <meta name="theme-color"> cannot resolve
 * CSS variables or oklch, so they need resolved hex. src/lib/palette.ts
 * (parity-tested against globals.css) is the only place that hex may live.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { palette } from '../palette'
import {
  COLOR_FUNCTION,
  HEX_ALPHA,
  HEX_LITERAL,
  matchesIn,
  paintLiterals,
  rel,
  walk,
} from './source-scan'

const ROOTS = ['src/app/api/og', 'src/emails', 'src/lib/og-card.ts', 'src/app/viewport.ts']
const files = ROOTS.flatMap(walk)

/**
 * A quoted paint value OG images and email may use: `${palette.key}` references
 * (resolved hex), alone or in gradients built from them (angles, stops, direction
 * keywords and `transparent` aside), or `none` / `currentColor` / `inherit`. Satori and
 * email clients cannot resolve `var(--…)`, so chart tokens are not allowed here.
 */
function paletteOnlyPaint(quoted: string): boolean {
  const raw = quoted.slice(1, -1).trim()
  const interpolations = [...raw.matchAll(/\$\{([^{}]*)\}/g)].map((m) => m[1]!.trim())
  if (!interpolations.every((ref) => /^palette\.[\w$]+$/.test(ref))) return false
  if (/^(?:none|currentColor|inherit)$/.test(raw)) return true
  // A value with no palette reference is a literal colour, whatever it spells.
  if (interpolations.length === 0) return false
  const rest = raw
    .replace(/\$\{[^{}]*\}/g, '')
    .replace(/\b(?:repeating-)?(?:linear|radial|conic)-gradient\(/g, '(')
    .replace(/\bto\s+(?:top|bottom|left|right)(?:\s+(?:top|bottom|left|right))?/g, '')
    .replace(/\b(?:transparent|circle|ellipse|at|center|top|bottom|left|right)\b/g, '')
    .replace(/-?\d*\.?\d+(?:deg|turn|rad|%|px|rem|em)?/g, '')
  return /^[\s(),]*$/.test(rest)
}

function offenders(entries: Array<{ name: string; src: string }>): string[] {
  const out: string[] = []
  for (const { name, src } of entries) {
    const hits = [
      ...matchesIn(src, HEX_LITERAL),
      ...matchesIn(src, HEX_ALPHA),
      ...matchesIn(src, COLOR_FUNCTION),
      ...paintLiterals(src, paletteOnlyPaint),
    ]
    if (hits.length > 0) out.push(`${name}: ${hits.join(', ')}`)
  }
  return out
}

describe('palette.ts is the only hex home for OG, email and viewport', () => {
  it('has no hex literal or colour function in those sources', () => {
    const entries = files.map((f) => ({ name: rel(f), src: readFileSync(f, 'utf8') }))
    expect(entries.length).toBeGreaterThan(0)
    expect(offenders(entries)).toEqual([])
  })

  it('imports the palette in every file that sets a colour', () => {
    const required = [
      'src/app/api/og/route.tsx',
      'src/emails/auto-reply.tsx',
      'src/emails/contact-notification.tsx',
      'src/lib/og-card.ts',
      'src/app/viewport.ts',
    ]
    for (const file of required) {
      const src = readFileSync(file, 'utf8')
      expect(src, file).toMatch(/from '(@\/lib\/palette|\.\/palette)'/)
    }
  })

  it('palette values are six-digit lowercase hex', () => {
    for (const [key, value] of Object.entries(palette)) {
      expect(value, key).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('self-test: reports a seeded hex and ignores a palette reference', () => {
    const seeded = offenders([
      { name: 'seed-bad', src: "const s = { color: '#1a1a2e' }" },
      { name: 'seed-good', src: 'const s = { color: palette.foreground }' },
    ])
    expect(seeded).toHaveLength(1)
    expect(seeded[0]).toContain('seed-bad')
  })

  it.each([
    "const s = { border: '1px solid #ccc' }",
    "const s = { background: '#abcdef url(x)' }",
    `const s = { background: \`linear-gradient(\${palette.primary}33, \${palette.card})\` }`,
    "const s = { color: 'white' }",
    "const s = { borderColor: 'gray' }",
    'const s = <p style={{ color: `red` }} />',
    "const s = { borderTop: '1px solid black' }",
    "const s = { color: 'var(--color-foreground)' }",
    `const s = { background: \`linear-gradient(\${palette.card}, \${tint})\` }`,
    "const s = { background: 'linear-gradient(red, blue)' }",
    "const s = { borderColor: 'transparent' }",
  ])('self-test: reports %s', (src) => {
    expect(offenders([{ name: 'seed', src }])).toHaveLength(1)
  })

  it.each([
    `const s = { background: \`linear-gradient(135deg, \${palette.card}, \${palette.background})\` }`,
    `const s = { border: \`1px solid \${palette.border}\` }`,
    "const s = { textDecoration: 'underline' }",
    `const s = { color: \`\${palette.foreground}\` }`,
    `const s = { background: \`linear-gradient(to right, \${palette.card}, transparent 80%)\` }`,
  ])('self-test: passes %s', (src) => {
    expect(offenders([{ name: 'seed', src }])).toEqual([])
  })
})
