// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { prerenderWithQuery } from '../../../__tests__/_prerender'
import { RevOpsMaturityScorecard } from '../revops-maturity-scorecard'
import { RevOpsMaturityScorecardUrl } from '../revops-maturity-scorecard-url'
import { QUESTIONS } from '@/lib/revops-maturity'

type Update = { searchParams: URLSearchParams; options: { history: string } }

const CODE = '2222111155553333'
const last = (updates: Update[]) => updates[updates.length - 1]?.searchParams

function renderLive(query: string, onUrlUpdate: (e: Update) => void = () => {}) {
  window.history.replaceState(null, '', `/tools/revops-maturity-scorecard${query}`)
  return render(
    <NuqsTestingAdapter searchParams={query} onUrlUpdate={onUrlUpdate}>
      <RevOpsMaturityScorecardUrl />
    </NuqsTestingAdapter>
  )
}

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('scorecard prerender', () => {
  it('is the empty scorecard with no Copy link whatever the query says', async () => {
    const { html, errors } = await prerenderWithQuery(`?a=${CODE}`, <RevOpsMaturityScorecardUrl />)
    expect(errors).toEqual([])
    expect(html).toMatch(/<!--\$!--><template data-dgst=""/)
    expect(new DOMParser().parseFromString(html, 'text/html').body.textContent).toContain(
      '0 of 16 answered'
    )
    expect(html).not.toContain('Copy link')
  })
})

describe('RevOpsMaturityScorecardUrl (live)', () => {
  it('seeds a full code and shows Copy link', async () => {
    renderLive(`?a=${CODE}`)
    await waitFor(() => expect(screen.getByText('16 of 16 answered')).toBeTruthy())
    expect(document.querySelectorAll('input[type="radio"]:checked')).toHaveLength(16)
    expect(screen.getByText('Defined')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy()
  })

  it('ignores a wrong-length code and drops it from the URL', async () => {
    const updates: Update[] = []
    renderLive('?a=33', (e) => updates.push(e))
    expect(screen.getByText('0 of 16 answered')).toBeTruthy()
    await waitFor(() => expect(updates.length).toBeGreaterThan(0))
    expect(last(updates)?.has('a')).toBe(false)
  })

  it('writes answers as given with replace, and Reset clears the param', async () => {
    const updates: Update[] = []
    renderLive('', (e) => updates.push(e))
    fireEvent.click(screen.getAllByRole('radio', { name: '3 Somewhat' })[0]!)
    await waitFor(() =>
      expect(last(updates)?.get('a')).toBe(`3${'-'.repeat(QUESTIONS.length - 1)}`)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Reset answers' }))
    await waitFor(() => expect(last(updates)?.has('a')).toBe(false))
    expect(updates.every((u) => u.options.history === 'replace')).toBe(true)
  })
})

describe('RevOpsMaturityScorecard share props', () => {
  it('seeds, reports and offers Copy link after the live regions', () => {
    const onAnswersChange = vi.fn()
    const initial = { [QUESTIONS[0]!.id]: 3 }
    render(
      <RevOpsMaturityScorecard
        initialAnswers={initial}
        onAnswersChange={onAnswersChange}
        shareUrl={() => 'http://localhost/'}
      />
    )
    expect(onAnswersChange).toHaveBeenCalledWith(initial)
    const region = screen.getByRole('region', { name: 'Your result' })
    const button = screen.getByRole('button', { name: 'Copy link' })
    expect(region.contains(button)).toBe(true)
    for (const live of region.querySelectorAll('[aria-live]'))
      expect(live.contains(button)).toBe(false)
  })

  it('has no Copy link without answers or without shareUrl', () => {
    const { unmount } = render(<RevOpsMaturityScorecard shareUrl={() => 'http://localhost/'} />)
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
    unmount()
    render(<RevOpsMaturityScorecard initialAnswers={{ [QUESTIONS[0]!.id]: 3 }} />)
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
  })
})
