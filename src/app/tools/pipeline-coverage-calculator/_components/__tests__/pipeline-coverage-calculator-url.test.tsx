// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CALCULATOR_DEFAULTS } from '@/lib/pipeline-coverage'
import { prerenderWithQuery } from '../../../__tests__/_prerender'
import { PipelineCoverageCalculator } from '../pipeline-coverage-calculator'
import { PipelineCoverageCalculatorUrl } from '../pipeline-coverage-calculator-url'

type Update = { searchParams: URLSearchParams; options: { history: string } }

function renderLive(query: string, onUrlUpdate: (e: Update) => void = () => {}) {
  window.history.replaceState(null, '', `/tools/pipeline-coverage-calculator${query}`)
  return render(
    <NuqsTestingAdapter searchParams={query} onUrlUpdate={onUrlUpdate}>
      <PipelineCoverageCalculatorUrl />
    </NuqsTestingAdapter>
  )
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement
const target = () => field('Revenue target (this period)')
const win = () => field('Win rate')

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('calculator prerender', () => {
  it('is the defaults with no Copy link whatever the query says', async () => {
    const { html, errors } = await prerenderWithQuery(
      '?target=2500000&win=40',
      <PipelineCoverageCalculatorUrl />
    )
    expect(errors).toEqual([])
    expect(html).toMatch(/<!--\$!--><template data-dgst=""/)
    expect(html).toContain('value="1,000,000"')
    expect(html).toContain('value="25"')
    expect(html).not.toContain('Copy link')
  })
})

describe('PipelineCoverageCalculatorUrl (live)', () => {
  it('seeds from valid params and shows Copy link', async () => {
    renderLive('?target=2500000&win=40&deal=50000')
    await waitFor(() => expect(target().value).toBe('2,500,000'))
    expect(win().value).toBe('40')
    expect(field('Average deal size (optional)').value).toBe('50,000')
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy()
  })

  it('shows defaults for invalid values and drops them from the URL', async () => {
    const updates: Update[] = []
    renderLive('?target=abc&win=150&foo=bar', (e) => updates.push(e))
    await waitFor(() => expect(updates.length).toBeGreaterThan(0))
    expect(target().value).toBe('1,000,000')
    expect(win().value).toBe('25')
    const last = updates[updates.length - 1]!
    expect(last.searchParams.has('target')).toBe(false)
    expect(last.searchParams.has('win')).toBe(false)
    expect(last.searchParams.get('foo')).toBe('bar')
    expect(updates.every((u) => u.options.history === 'replace')).toBe(true)
  })

  it('normalises shorthand in the URL', async () => {
    const updates: Update[] = []
    renderLive('?target=2.5m', (e) => updates.push(e))
    await waitFor(() => expect(target().value).toBe('2,500,000'))
    await waitFor(() =>
      expect(updates[updates.length - 1]?.searchParams.get('target')).toBe('2500000')
    )
  })

  it('writes edits with replace and drops an invalid field', async () => {
    const updates: Update[] = []
    renderLive('', (e) => updates.push(e))
    fireEvent.change(target(), { target: { value: '3000000' } })
    await waitFor(() =>
      expect(updates[updates.length - 1]?.searchParams.get('target')).toBe('3000000')
    )
    fireEvent.change(target(), { target: { value: 'abc' } })
    await waitFor(() => expect(updates[updates.length - 1]?.searchParams.has('target')).toBe(false))
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
    expect(updates.every((u) => u.options.history === 'replace')).toBe(true)
  })
})

describe('Copy link right after an edit', () => {
  it('copies the new inputs before the address bar has them', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      renderLive('')
      fireEvent.change(target(), { target: { value: '3000000' } })
      // The testing adapter never touches window.location, so this proves the copied URL
      // comes from the reported record and not from the (lagging) address bar.
      expect(window.location.search).toBe('')
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
      const copied = new URL(writeText.mock.calls[0]![0] as string)
      expect(copied.pathname).toBe('/tools/pipeline-coverage-calculator')
      expect(copied.searchParams.get('target')).toBe('3000000')
      expect(copied.searchParams.has('win')).toBe(false)
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard')
    }
  })
})

describe('PipelineCoverageCalculator share props', () => {
  it('seeds from initial and reports its texts', () => {
    const onShareChange = vi.fn()
    render(
      <PipelineCoverageCalculator
        initial={{ ...CALCULATOR_DEFAULTS, target: '2500000', win: '40' }}
        onShareChange={onShareChange}
        shareUrl={() => 'http://localhost/'}
      />
    )
    expect(target().value).toBe('2,500,000')
    expect(win().value).toBe('40')
    expect(onShareChange).toHaveBeenCalledWith({
      ...CALCULATOR_DEFAULTS,
      target: '2500000',
      win: '40',
    })
    const region = screen.getByRole('region', { name: 'Your coverage' })
    const button = screen.getByRole('button', { name: 'Copy link' })
    expect(region.contains(button)).toBe(true)
    expect(region.querySelector('[aria-live]')?.contains(button)).toBe(false)
  })

  it('has no Copy link by default', () => {
    render(<PipelineCoverageCalculator />)
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
  })
})
