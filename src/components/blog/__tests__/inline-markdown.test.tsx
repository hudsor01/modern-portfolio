import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { InlineMarkdown } from '@/components/blog/inline-markdown'
import { CardLink } from '@/components/ui/card-link'

function renderValue(value: string) {
  return render(
    <div data-testid="out">
      <InlineMarkdown value={value} />
    </div>
  ).container.firstElementChild as HTMLElement
}

describe('InlineMarkdown', () => {
  it('renders **bold** as strong.text-foreground with no markers', () => {
    const c = renderValue('**Bold** move')
    expect(c.innerHTML).toBe('<strong class="text-foreground">Bold</strong> move')
  })

  it.each(['*Soft* sell', '_Soft_ sell'])('renders %s as em.italic', (value) => {
    expect(renderValue(value).innerHTML).toBe('<em class="italic">Soft</em> sell')
  })

  it('renders nested emphasis as strong > em', () => {
    expect(renderValue('**a *b* c**').innerHTML).toBe(
      '<strong class="text-foreground">a </strong><strong class="text-foreground"><em class="italic">b</em></strong><strong class="text-foreground"> c</strong>'
    )
  })

  // CR-01 (phase 48 review): titles with no emphasis render exactly as stored.
  it.each([
    'Pipeline Velocity',
    'Mapping Stage__c to Forecast__c in Salesforce',
    'Use Stage__c',
    'snake_case_field cleanup',
    'Why 2 * 3 * 4 matters',
    'A stray ** pair',
  ])('renders %j as its own text, unwrapped', (value) => {
    const c = renderValue(value)
    expect(c.textContent).toBe(value)
    expect(c.children).toHaveLength(0)
  })

  // WR-03 (phase 48 re-review): a code span or escape never turns into emphasis.
  it.each([
    ['Fix `IF(A*B > C*D)` in formulas', 'Fix IF(A*B > C*D) in formulas'],
    ['Use \\*literal\\* stars', 'Use *literal* stars'],
  ])('renders %j as the plain text %j', (value, text) => {
    const c = renderValue(value)
    expect(c.textContent).toBe(text)
    expect(c.children).toHaveLength(0)
  })

  it('emits no empty elements (IN-01)', () => {
    for (const value of ['*a**', '**Bold** move', '__x__ y _z_', '**a *b* c**']) {
      for (const el of renderValue(value).querySelectorAll('*')) expect(el.textContent).not.toBe('')
    }
  })

  it('renders markup-looking text as literal text (T-48-01)', () => {
    const c = renderValue('<img src=x onerror=alert(1)> **x**')
    expect(c.querySelector('img')).toBeNull()
    expect(c.textContent).toBe('<img src=x onerror=alert(1)> x')
  })

  // WR-01 (phase 48 review): the accessible name keeps the space between runs. A string
  // `name` is an exact, whole-name match for role queries.
  it.each([
    ['**Bold** move', 'Bold move'],
    ['A __bold__ move', 'A bold move'],
    ['Use Stage__c', 'Use Stage__c'],
  ])('names a CardLink around %j exactly %j', (value, name) => {
    render(
      <CardLink href="/x">
        <InlineMarkdown value={value} />
      </CardLink>
    )
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(screen.getByRole('link', { name }).textContent).toBe(name)
  })
})
