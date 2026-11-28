import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Card } from '../card'

function classesOf(el: HTMLElement): string[] {
  return el.className.split(/\s+/).filter(Boolean)
}

describe('Card', () => {
  it('renders the default chrome with no hover and no transition', () => {
    render(<Card data-testid="c">x</Card>)
    const el = screen.getByTestId('c')
    const cls = classesOf(el)
    expect(el.tagName).toBe('DIV')
    expect(el.getAttribute('data-slot')).toBe('card')
    for (const c of [
      'rounded-card',
      'border',
      'border-border',
      'bg-card',
      'text-card-foreground',
      'shadow-sm',
      'flex',
      'flex-col',
      'gap-6',
      'py-6',
    ]) {
      expect(cls).toContain(c)
    }
    expect(cls.some((c) => c.startsWith('hover:'))).toBe(false)
    expect(cls.some((c) => c.startsWith('transition'))).toBe(false)
  })

  it('interactive adds the IH hover treatment', () => {
    render(<Card variant="interactive" data-testid="c" />)
    const cls = classesOf(screen.getByTestId('c'))
    for (const c of [
      'transition',
      'duration-300',
      'ease-out',
      'hover:border-primary/40',
      'hover:shadow-md',
    ]) {
      expect(cls).toContain(c)
    }
    expect(cls).not.toContain('hover-lift')
  })

  it('lift adds hover-lift and implies interactive', () => {
    render(<Card lift data-testid="c" />)
    const cls = classesOf(screen.getByTestId('c'))
    expect(cls).toContain('hover-lift')
    expect(cls).toContain('hover:border-primary/40')
    expect(cls).toContain('hover:shadow-md')
  })

  it('padding none adds no padding and no flex', () => {
    render(<Card padding="none" data-testid="c" />)
    const cls = classesOf(screen.getByTestId('c'))
    expect(cls).not.toContain('flex')
    expect(cls.some((c) => /^(p|py|px)-/.test(c))).toBe(false)
  })

  it.each([
    ['sm', 'p-4'],
    ['md', 'p-6'],
    ['lg', 'p-8'],
  ] as const)('padding %s gives %s without flex', (padding, expected) => {
    render(<Card padding={padding} data-testid="c" />)
    const cls = classesOf(screen.getByTestId('c'))
    expect(cls).toContain(expected)
    expect(cls).not.toContain('flex')
  })

  it('asChild renders the child element and keeps href and data-slot', () => {
    render(
      <Card asChild padding="md">
        <a href="/x">x</a>
      </Card>
    )
    const el = screen.getByRole('link')
    expect(el.tagName).toBe('A')
    expect(el.getAttribute('href')).toBe('/x')
    expect(el.getAttribute('data-slot')).toBe('card')
    expect(classesOf(el)).toContain('rounded-card')
    expect(classesOf(el)).toContain('p-6')
  })

  it('merges className without dropping the chrome', () => {
    render(
      <Card padding="md" className="sm:p-8 print:rounded-none print:shadow-none" data-testid="c" />
    )
    const cls = classesOf(screen.getByTestId('c'))
    for (const c of ['p-6', 'sm:p-8', 'rounded-card', 'print:rounded-none', 'print:shadow-none']) {
      expect(cls).toContain(c)
    }
  })

  it('a later rounded-xl replaces rounded-card', () => {
    render(<Card className="rounded-xl" data-testid="c" />)
    const cls = classesOf(screen.getByTestId('c'))
    expect(cls).toContain('rounded-xl')
    expect(cls).not.toContain('rounded-card')
  })
})
