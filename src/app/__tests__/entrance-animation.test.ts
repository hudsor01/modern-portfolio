// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { declarations, stripCssComments } from './css-rules'

/**
 * The fade-in entrance must hold its `from` keyframe during an animation-delay.
 * With fill-mode `forwards` a staggered element (project cards, metric cards)
 * painted fully visible, snapped to opacity 0 when its delay ended, then faded
 * in again. `both` applies the first keyframe from the start.
 */

const GLOBALS = stripCssComments(readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8'))

function animationOf(selector: string): string | undefined {
  return declarations(GLOBALS).find(
    (d) => d.property === 'animation' && d.context.length === 1 && d.context[0] === selector
  )?.value
}

describe('entrance animation fill mode', () => {
  it('.animate-fade-in-up fills both ways, so a delayed element never flashes', () => {
    const value = animationOf('.animate-fade-in-up')
    expect(value).toBeDefined()
    expect(value?.split(/\s+/)).toContain('both')
    expect(value?.split(/\s+/)).not.toContain('forwards')
  })

  it('the lookup reads a real rule (positive control)', () => {
    expect(animationOf('.animate-scale-in')).toBe('scale-in 0.4s ease-out forwards')
  })
})
