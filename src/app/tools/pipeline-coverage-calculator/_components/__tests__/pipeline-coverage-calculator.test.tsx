// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react'
import { PipelineCoverageCalculator } from '../pipeline-coverage-calculator'

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 0))
})

const NEG = 'Negative amounts are not allowed. Enter a positive number.'

/** jsdom never sets validity.badInput, so stub it before firing the input event. */
function setBadInput(input: HTMLInputElement, bad: boolean) {
  Object.defineProperty(input, 'validity', { value: { badInput: bad }, configurable: true })
}
/** Renders the calculator with Win rate flagged as malformed text (badInput set, value ''). */
function renderWithMalformedWinRate() {
  render(<PipelineCoverageCalculator />)
  const win = screen.getByLabelText('Win rate') as HTMLInputElement
  setBadInput(win, true)
  fireEvent.input(win, { target: { value: '' } })
  return win
}
/** Win rate is flagged: the field alert reads `message`, it is described by it, and the panel names the field. */
function expectWinRateFlagged(win: HTMLInputElement, message: string) {
  const alert = screen.getByRole('alert')
  expect(alert.textContent).toBe(message)
  expect(win.getAttribute('aria-invalid')).toBe('true')
  expect(win.getAttribute('aria-describedby')).toBe(alert.id)
  expect(win.className).toContain('aria-invalid:border-destructive')
  expect(panelText()).toBe('Fix “Win rate” to see your coverage.')
}
const getTarget = () => screen.getByLabelText('Revenue target (this period)') as HTMLInputElement
const panel = () => screen.getByRole('region', { name: 'Your coverage' })
const panelText = () => panel().textContent ?? ''
/** The results live region: the only part of the panel announced as it changes. */
const liveText = () => panel().querySelector('[aria-live="polite"]')?.textContent ?? ''

describe('PipelineCoverageCalculator', () => {
  it('shows the revenue target with grouped digits and keeps grouping while typing', () => {
    render(<PipelineCoverageCalculator />)
    const target = screen.getByLabelText('Revenue target (this period)') as HTMLInputElement
    expect(target.value).toBe('1,000,000')
    fireEvent.change(target, { target: { value: '2500000' } })
    expect(target.value).toBe('2,500,000')
    fireEvent.change(target, { target: { value: '2,500,0000' } })
    expect(target.value).toBe('25,000,000')
  })

  it('formats optional money fields like the target', () => {
    render(<PipelineCoverageCalculator />)
    const deal = screen.getByLabelText('Average deal size (optional)') as HTMLInputElement
    fireEvent.change(deal, { target: { value: '50000' } })
    expect(deal.value).toBe('50,000')
  })

  it('renders the headline coverage as a display figure', () => {
    render(<PipelineCoverageCalculator />)
    const headline = screen.getByText('4.0×')
    expect(headline.className).toContain('text-5xl')
    expect(headline.className).toContain('font-bold')
  })

  it('does not stretch the result card to the input card height at lg', () => {
    const { container } = render(<PipelineCoverageCalculator />)
    expect(container.contains(panel())).toBe(true)
    expect(panel().className).toContain('lg:self-start')
  })

  it('flags a negative amount instead of silently turning it positive', () => {
    render(<PipelineCoverageCalculator />)
    const target = getTarget()
    fireEvent.change(target, { target: { value: '-5' } })
    expect(target.value).toBe('-5')
    expect(target.getAttribute('aria-invalid')).toBe('true')
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe(NEG)
    expect(target.getAttribute('aria-describedby')).toBe(alert.id)
    expect(panelText()).toBe('Fix “Revenue target” to see your coverage.')
  })

  it('gives letters, exponents and malformed suffixes one message, then recovers when corrected', () => {
    render(<PipelineCoverageCalculator />)
    const target = getTarget()
    for (const typed of ['abc-12,5e3x', '1e6', '5km']) {
      fireEvent.change(target, { target: { value: typed } })
      expect(target.value).toBe(typed)
      expect(screen.getByRole('alert').textContent).toBe('Enter numbers only')
    }
    fireEvent.change(target, { target: { value: '1500000' } })
    expect(target.value).toBe('1,500,000')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(target.getAttribute('aria-invalid')).toBe('false')
  })

  it('caps the target at $10B but accepts exactly $10B', () => {
    render(<PipelineCoverageCalculator />)
    const target = getTarget()
    fireEvent.change(target, { target: { value: '10000000001' } })
    expect(target.value).toBe('10000000001')
    expect(screen.getByRole('alert').textContent).toBe('Enter a target up to $10B')
    expect(panelText()).toBe('Fix “Revenue target” to see your coverage.')
    fireEvent.change(target, { target: { value: '10000000000' } })
    expect(target.value).toBe('10,000,000,000')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(panelText()).toContain('Required coverage')
  })

  it('caps average deal size at $10B and names it in the panel', () => {
    render(<PipelineCoverageCalculator />)
    const deal = screen.getByLabelText('Average deal size (optional)') as HTMLInputElement
    fireEvent.change(deal, { target: { value: '10000000001' } })
    expect(screen.getByRole('alert').textContent).toBe('Enter an amount up to $10B')
    expect(panelText()).toBe('Fix “Average deal size” to see your coverage.')
  })

  it('flags malformed text in Win rate via validity.badInput, then recovers', () => {
    const win = renderWithMalformedWinRate()
    expectWinRateFlagged(win, 'Enter numbers only')
    setBadInput(win, false)
    fireEvent.input(win, { target: { value: '30' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(win.getAttribute('aria-invalid')).toBe('false')
    expect(panelText()).toContain('Required coverage')
  })

  it('flags negative and out-of-range percent values per field', () => {
    render(<PipelineCoverageCalculator />)
    const win = screen.getByLabelText('Win rate') as HTMLInputElement
    const qual = screen.getByLabelText('% truly qualified') as HTMLInputElement
    const safety = screen.getByLabelText('Safety margin') as HTMLInputElement
    fireEvent.input(win, { target: { value: '-5' } })
    expect(screen.getByRole('alert').textContent).toBe(NEG)
    fireEvent.input(win, { target: { value: '150' } })
    expect(screen.getByRole('alert').textContent).toBe('Win rate can’t exceed 100%.')
    fireEvent.input(win, { target: { value: '25' } })
    fireEvent.input(qual, { target: { value: '150' } })
    expect(screen.getByRole('alert').textContent).toBe('Enter a percentage up to 100%.')
    expect(panelText()).toBe('Fix “% truly qualified” to see your coverage.')
    fireEvent.input(qual, { target: { value: '100' } })
    fireEvent.input(safety, { target: { value: '-1' } })
    expect(screen.getByRole('alert').textContent).toBe(NEG)
    fireEvent.input(safety, { target: { value: '1001' } })
    expect(screen.getByRole('alert').textContent).toBe('Enter a margin up to 1,000%.')
  })

  it('names the first failing field in DOM order when several are invalid', () => {
    render(<PipelineCoverageCalculator />)
    fireEvent.change(getTarget(), { target: { value: 'abc' } })
    fireEvent.input(screen.getByLabelText('Win rate'), { target: { value: '150' } })
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    expect(panelText()).toBe('Fix “Revenue target” to see your coverage.')
  })

  it('moves focus to the failing field from the panel button', () => {
    render(<PipelineCoverageCalculator />)
    const win = screen.getByLabelText('Win rate') as HTMLInputElement
    fireEvent.input(win, { target: { value: '150' } })
    fireEvent.click(screen.getByRole('button', { name: 'Win rate' }))
    expect(document.activeElement).toBe(win)
  })

  it('bounds extreme output instead of printing absurd figures', () => {
    const { container } = render(<PipelineCoverageCalculator />)
    fireEvent.change(getTarget(), { target: { value: '10000000000' } })
    fireEvent.input(screen.getByLabelText('Win rate'), { target: { value: '0.0001' } })
    expect(container.contains(panel())).toBe(true)
    const text = liveText()
    expect(text).toContain('$1T+')
    expect(text).toContain('1,000×+')
    expect(text).not.toMatch(/[\d,]{5,}T/)
  })

  // A type="number" input reports value '' both when empty and when it holds malformed
  // text, so these transitions leave the value at '' and only the input event reports them.
  it.each(['Win rate', '% truly qualified', 'Safety margin'])(
    'flags malformed text typed into an empty %s field, although its value stays ""',
    (label) => {
      render(<PipelineCoverageCalculator />)
      const input = screen.getByLabelText(label) as HTMLInputElement
      fireEvent.input(input, { target: { value: '' } })
      setBadInput(input, true)
      fireEvent.input(input, { target: { value: '' } }) // a lone "e" typed into the empty field
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toBe('Enter numbers only')
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(input.getAttribute('aria-describedby')).toBe(alert.id)
      expect(panelText()).toBe(`Fix “${label}” to see your coverage.`)
    }
  )

  it.each(['% truly qualified', 'Safety margin'])(
    'drops the malformed flag when a flagged %s field is cleared',
    (label) => {
      render(<PipelineCoverageCalculator />)
      const input = screen.getByLabelText(label) as HTMLInputElement
      setBadInput(input, true)
      fireEvent.input(input, { target: { value: '' } })
      expect(screen.getByRole('alert').textContent).toBe('Enter numbers only')
      setBadInput(input, false)
      fireEvent.input(input, { target: { value: '' } }) // select-all + Delete: still ''
      expect(screen.queryByRole('alert')).toBeNull()
      expect(input.getAttribute('aria-invalid')).toBe('false')
      expect(input.className).not.toContain('border-destructive!')
      expect(input.className).toContain('aria-invalid:border-destructive')
      expect(panelText()).toContain('Required coverage')
    }
  )

  it('drops the malformed flag when a flagged Win rate is cleared', () => {
    const win = renderWithMalformedWinRate()
    expect(screen.getByRole('alert').textContent).toBe('Enter numbers only')
    setBadInput(win, false)
    fireEvent.input(win, { target: { value: '' } })
    expect(screen.queryByText('Enter numbers only')).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe('Enter a win rate.')
  })

  it.each(['', '0'])(
    'flags a revenue target of "%s" on the field and names it in the panel',
    (v) => {
      render(<PipelineCoverageCalculator />)
      const target = getTarget()
      fireEvent.change(target, { target: { value: v } })
      expect(target.value).toBe(v)
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toBe('Enter a revenue target greater than $0.')
      expect(target.getAttribute('aria-invalid')).toBe('true')
      expect(target.getAttribute('aria-describedby')).toBe(alert.id)
      expect(target.className).toContain('aria-invalid:border-destructive')
      expect(panelText()).toBe('Fix “Revenue target” to see your coverage.')
      fireEvent.click(screen.getByRole('button', { name: 'Revenue target' }))
      expect(document.activeElement).toBe(target)
    }
  )

  it('flags an empty win rate on the field and names it in the panel', () => {
    render(<PipelineCoverageCalculator />)
    const win = screen.getByLabelText('Win rate') as HTMLInputElement
    fireEvent.input(win, { target: { value: '' } })
    expectWinRateFlagged(win, 'Enter a win rate.')
  })

  it('a win rate of 0 is flagged on the field, not only in the panel', () => {
    render(<PipelineCoverageCalculator />)
    const win = screen.getByLabelText('Win rate') as HTMLInputElement
    fireEvent.input(win, { target: { value: '0' } })
    expect(screen.getByRole('alert').textContent).toBe('Win rate must be greater than 0%.')
    expect(win.getAttribute('aria-invalid')).toBe('true')
    expect(panelText()).toBe('Fix “Win rate” to see your coverage.')
  })

  it('leaves the optional money fields unflagged when empty', () => {
    render(<PipelineCoverageCalculator />)
    for (const label of ['Average deal size (optional)', 'Open pipeline today (optional)']) {
      const input = screen.getByLabelText(label) as HTMLInputElement
      fireEvent.change(input, { target: { value: '5' } })
      fireEvent.change(input, { target: { value: '' } })
      expect(input.getAttribute('aria-invalid')).toBe('false')
    }
    expect(screen.queryByRole('alert')).toBeNull()
    expect(panelText()).toContain('Required coverage')
  })

  it('a preset clears a malformed win rate', () => {
    renderWithMalformedWinRate()
    expect(screen.getByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mid-market (25%)' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('announces each error once: the field alert, never the panel live region', () => {
    render(<PipelineCoverageCalculator />)
    const win = screen.getByLabelText('Win rate') as HTMLInputElement
    fireEvent.input(win, { target: { value: '150' } })
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(panelText()).toBe('Fix “Win rate” to see your coverage.')
    expect(liveText()).toBe('')
    expect(panel().querySelectorAll('[aria-live]')).toHaveLength(1)
    fireEvent.input(win, { target: { value: '25' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(liveText()).toContain('Required coverage')
  })

  it('echoes a normalized win rate, never the raw text', () => {
    render(<PipelineCoverageCalculator />)
    const win = screen.getByLabelText('Win rate') as HTMLInputElement
    fireEvent.input(win, { target: { value: '1e1' } })
    expect(liveText()).toContain('at a win rate of 10%')
    expect(liveText()).not.toContain('1e1')
    fireEvent.input(win, { target: { value: '025' } })
    expect(liveText()).toContain('at a win rate of 25%')
  })

  it('a hyphen inside an amount is an invalid character; a leading minus is negative', () => {
    render(<PipelineCoverageCalculator />)
    const target = getTarget()
    fireEvent.change(target, { target: { value: '5-3' } })
    expect(screen.getByRole('alert').textContent).toBe('Enter numbers only')
    fireEvent.change(target, { target: { value: '−5' } })
    expect(screen.getByRole('alert').textContent).toBe(NEG)
  })

  it.each([
    ['', '25'],
    ['0', '25'],
    ['.', '25'],
    ['$', '25'],
    ['abc', '25'],
    ['-5', '25'],
    ['1.2.3', '25'],
    ['10000000001', '25'],
    ['1000000', ''],
    ['1000000', '0'],
    ['1000000', '-1'],
    ['1000000', '101'],
    ['1000000', '1e400'],
  ])('target "%s" / win rate "%s": shows a field error and no result figures', (t, w) => {
    render(<PipelineCoverageCalculator />)
    fireEvent.change(getTarget(), { target: { value: t } })
    fireEvent.input(screen.getByLabelText('Win rate'), { target: { value: w } })
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(panelText()).toMatch(/^Fix “(Revenue target|Win rate)” to see your coverage\.$/)
    expect(liveText()).toBe('')
  })

  it('keeps the caret on the same digit when a comma is inserted mid-string', () => {
    render(<PipelineCoverageCalculator />)
    const target = screen.getByLabelText('Revenue target (this period)') as HTMLInputElement
    target.focus()
    // Field shows "1,000,000"; the user types a 0 after the first digit: "10,000,000"
    // reads as "1,0000,000" mid-edit with the caret at 3, which re-groups to "10,000,000"
    // and must keep the caret after the second digit.
    // Native setter + input event, so React sees a real edit with the caret where the user left it.
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    act(() => {
      setValue?.call(target, '1,0000,000')
      target.setSelectionRange(3, 3)
      target.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(target.value).toBe('10,000,000')
    expect(target.selectionStart).toBe(2)
  })

  describe('shorthand amounts (TOOL-02)', () => {
    const fields = [
      ['Revenue target (this period)', 'target'],
      ['Average deal size (optional)', 'amount'],
      ['Open pipeline today (optional)', 'amount'],
    ] as const

    it('keeps shorthand while focused and computes with the expansion', () => {
      render(<PipelineCoverageCalculator />)
      const target = getTarget()
      fireEvent.change(target, { target: { value: '2.5M' } })
      expect(target.value).toBe('2.5M')
      expect(screen.queryByRole('alert')).toBeNull()
      expect(target.getAttribute('aria-invalid')).toBe('false')
      expect(panelText()).toContain('to hit $2.5M')
    })

    it('expands to grouped digits on blur in every money field', () => {
      for (const [label] of fields) {
        for (const [typed, shown] of [
          ['2.5M', '2,500,000'],
          ['$500k', '500,000'],
          ['1.1k', '1,100'],
          ['2.675m', '2,675,000'],
        ]) {
          cleanup()
          render(<PipelineCoverageCalculator />)
          const input = screen.getByLabelText(label) as HTMLInputElement
          fireEvent.change(input, { target: { value: typed } })
          expect(input.value).toBe(typed)
          fireEvent.blur(input)
          expect(input.value, `${label} ${typed}`).toBe(shown)
        }
      }
    })

    it('caps after expansion', () => {
      render(<PipelineCoverageCalculator />)
      const target = getTarget()
      fireEvent.change(target, { target: { value: '10b' } })
      expect(screen.queryByRole('alert')).toBeNull()
      fireEvent.change(target, { target: { value: '10.1b' } })
      expect(screen.getByRole('alert').textContent).toBe('Enter a target up to $10B')
      cleanup()
      render(<PipelineCoverageCalculator />)
      const deal = screen.getByLabelText('Average deal size (optional)') as HTMLInputElement
      fireEvent.change(deal, { target: { value: '10.1b' } })
      expect(screen.getByRole('alert').textContent).toBe('Enter an amount up to $10B')
    })

    it('keeps malformed shorthand as typed with its message, also after blur', () => {
      render(<PipelineCoverageCalculator />)
      const target = getTarget()
      for (const [typed, message] of [
        ['2.5.5k', 'Use a single decimal point.'],
        ['k', 'Enter numbers only'],
        ['5kk', 'Enter numbers only'],
        ['5 k', 'Enter numbers only'],
        ['5km', 'Enter numbers only'],
      ]) {
        fireEvent.change(target, { target: { value: typed } })
        fireEvent.blur(target)
        expect(target.value).toBe(typed)
        expect(screen.getByRole('alert').textContent).toBe(message)
      }
    })
  })
})
