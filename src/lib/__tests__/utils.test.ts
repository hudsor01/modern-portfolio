// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { cn, escapeRegExp } from '@/lib/utils'

describe('cn', () => {
  it('joins class names with clsx + twMerge', () => {
    expect(cn('a', 'b')).toBe('a b')
  })

  it('deduplicates conflicting tailwind classes (last wins)', () => {
    // tailwind-merge resolves conflicts: px-2 vs px-4 → px-4
    expect(cn('px-2', 'px-4')).toBe('px-4')
  })

  it('handles arrays/falsy values', () => {
    expect(cn('a', false && 'b', null, undefined, ['c', 'd'])).toBe('a c d')
  })
})

describe('cn with the control scale keys', () => {
  it.each([
    [['h-control-md', 'h-12'], 'h-12'],
    [['h-12', 'h-control-md'], 'h-control-md'],
    [['h-control-md', 'h-control-sm'], 'h-control-sm'],
    [['min-h-control-lg', 'min-h-[44px]'], 'min-h-[44px]'],
    [['min-h-[44px]', 'min-h-control-lg'], 'min-h-control-lg'],
    [['h-control-md', 'min-h-control-md'], 'h-control-md min-h-control-md'],
    [['rounded-control', 'rounded-xl'], 'rounded-xl'],
    [['rounded-xl', 'rounded-control'], 'rounded-control'],
    [['rounded-control', 'rounded-full'], 'rounded-full'],
    [['rounded-card', 'rounded-xl'], 'rounded-xl'],
    [['rounded-2xl', 'rounded-card'], 'rounded-card'],
    [['rounded-card', 'rounded-t-none'], 'rounded-card rounded-t-none'],
  ])('cn(%j) is %s', (input, expected) => {
    expect(cn(...input)).toBe(expected)
  })
})

describe('cn with the certification title classes (tailwind-merge 3.7.2+)', () => {
  const base = 'leading-none font-semibold'

  it.each([
    [
      'keeps a leading-none the consumer writes after text-lg',
      'font-display text-lg leading-none font-semibold text-foreground mb-2',
      'font-display text-lg leading-none font-semibold text-foreground mb-2',
    ],
    [
      'drops the base leading-none when the consumer only sets text-lg',
      'font-display text-lg font-semibold text-foreground mb-2',
      'font-display text-lg font-semibold text-foreground mb-2',
    ],
  ])('%s', (_name, consumer, expected) => {
    expect(cn(base, consumer)).toBe(expected)
  })
})

describe('escapeRegExp', () => {
  it('escapes regex metacharacters', () => {
    expect(escapeRegExp('a.b*c')).toBe('a\\.b\\*c')
  })

  it('escapes parentheses and brackets', () => {
    expect(escapeRegExp('(hello) [world]')).toBe('\\(hello\\) \\[world\\]')
  })

  it('produces strings safe for new RegExp', () => {
    const escaped = escapeRegExp('1+2*3')
    expect(() => new RegExp(escaped)).not.toThrow()
  })
})
