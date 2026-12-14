import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { InlineMarkdown } from '@/components/blog/inline-markdown'
import { CardLink } from '@/components/ui/card-link'

function renderValue(value: string) {
  return render(
    <div data-testid="out">
      <InlineMarkdown value={value} />
    </div>
  ).container
}

describe('InlineMarkdown', () => {
  it('renders **bold** as strong.text-foreground with no markers', () => {
    const c = renderValue('**Bold** move')
    const strong = c.querySelectorAll('strong')
    expect(strong).toHaveLength(1)
    expect(strong[0]?.textContent).toBe('Bold')
    expect(strong[0]?.className).toContain('text-foreground')
    expect(c.textContent).toBe('Bold move')
    expect(c.textContent).not.toContain('*')
  })

  it.each(['*Soft* sell', '_Soft_ sell'])('renders %s as em.italic', (value) => {
    const c = renderValue(value)
    const em = c.querySelectorAll('em.italic')
    expect(em).toHaveLength(1)
    expect(em[0]?.textContent).toBe('Soft')
    expect(c.textContent).toBe('Soft sell')
  })

  it('leaves a plain title unchanged', () => {
    const c = renderValue('Pipeline Velocity')
    expect(c.textContent).toBe('Pipeline Velocity')
    expect(c.querySelector('strong, em')).toBeNull()
  })

  it('renders markup-looking text as literal text (T-48-01)', () => {
    const c = renderValue('<img src=x onerror=alert(1)> **x**')
    expect(c.querySelector('img')).toBeNull()
    expect(c.textContent).toContain('<img src=x onerror=alert(1)>')
  })

  it('keeps a CardLink named by the visible text without markers', () => {
    render(
      <CardLink href="/x">
        <InlineMarkdown value="**Bold** move" />
      </CardLink>
    )
    expect(screen.getAllByRole('link')).toHaveLength(1)
    // dom-accessibility-api drops the inter-token space (browsers keep it, which
    // e2e/card-links.spec.ts pins), so match the name without it here.
    const link = screen.getByRole('link', { name: /^Bold ?move$/ })
    expect(link.textContent).toBe('Bold move')
  })
})
