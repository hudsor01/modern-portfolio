// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { TIMING_CONSTANTS } from '@/lib/ui-thresholds'

const { errorMock } = vi.hoisted(() => ({ errorMock: vi.fn() }))
// BlogPostBody's server sanitizer is 'server-only'; the render here runs it as the server would.
vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: errorMock,
  }),
}))

import { BlogPostBody } from '../blog-post-body'

const writeText = vi.fn<(text: string) => Promise<void>>()

function fence(code: string, language = 'ts') {
  return `\`\`\`${language}\n${code}\n\`\`\``
}

async function click(el: HTMLElement) {
  // copyToClipboard awaits writeText before setting state; flush that promise.
  await act(async () => {
    fireEvent.click(el)
  })
}

beforeEach(() => {
  cleanup()
  writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('BlogPostArticle code blocks', () => {
  it('renders a fenced block with its language class and decoded source', () => {
    const { container } = render(
      <BlogPostBody content={fence('if (a < b && c > d) {}')} contentType="MARKDOWN" />
    )
    const code = container.querySelector('pre > code')
    expect(code?.className).toBe('language-ts')
    expect(code?.textContent).toBe('if (a < b && c > d) {}')
  })

  it('copies the block source and announces the copied state', async () => {
    render(<BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />)
    await click(screen.getByRole('button', { name: 'Copy code' }))
    expect(writeText).toHaveBeenCalledWith('const x = 1')
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
  })

  // Regression: CodeBlock used to be declared inside BlogPostArticle, so each
  // copy click re-rendered the article with a brand-new component type and
  // React remounted every code block (focus on the button was lost).
  it('keeps the same DOM nodes across a copy click instead of remounting', async () => {
    const { container } = render(
      <BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />
    )
    const pre = container.querySelector('pre')
    const button = screen.getAllByRole('button')[0] as HTMLElement
    button.focus()

    await click(button)

    expect(container.querySelector('pre')).toBe(pre)
    expect(screen.getAllByRole('button')[0]).toBe(button)
    expect(document.activeElement).toBe(button)
  })

  // Regression: copied state was keyed by the code string, so every block
  // with identical source flipped to "copied" together.
  it('marks only the clicked block as copied when two blocks share source', async () => {
    const md = `${fence('npm install')}\n\ntext\n\n${fence('npm install')}`
    render(<BlogPostBody content={md} contentType="MARKDOWN" />)
    await click(screen.getAllByRole('button')[0] as HTMLElement)

    // Re-query so this pins per-block state independently of node identity.
    const [first, second] = screen.getAllByRole('button') as [HTMLElement, HTMLElement]
    expect(first.getAttribute('aria-label')).toBe('Copied')
    expect(second.getAttribute('aria-label')).toBe('Copy code')
  })

  // Regression: the button was hover-only (opacity-0 until group-hover), so a
  // keyboard user tabbing to it focused an invisible control.
  it('shows the copy button on keyboard focus, not only on hover', () => {
    render(<BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />)
    const { classList } = screen.getByRole('button', { name: 'Copy code' })
    expect(classList).toContain('opacity-0')
    expect(classList).toContain('focus-visible:opacity-100')
  })

  it('swaps the visible icon with the copied state', async () => {
    render(<BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />)
    const button = screen.getByRole('button', { name: 'Copy code' })
    expect(button.querySelector('svg.lucide-copy')).not.toBeNull()

    await click(button)

    expect(button.querySelector('svg.lucide-check')).not.toBeNull()
    expect(button.querySelector('svg.lucide-copy')).toBeNull()
  })

  it('reverts to the copy state after the display window', async () => {
    vi.useFakeTimers()
    render(<BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />)
    await click(screen.getByRole('button', { name: 'Copy code' }))
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(TIMING_CONSTANTS.CLIPBOARD_COPY_DISPLAY)
    })

    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })

  it('stays copied for the full window and restarts it on a second click', async () => {
    vi.useFakeTimers()
    const displayMs = TIMING_CONSTANTS.CLIPBOARD_COPY_DISPLAY
    render(<BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />)
    const button = screen.getByRole('button', { name: 'Copy code' })

    await click(button)
    act(() => {
      vi.advanceTimersByTime(displayMs - 1)
    })
    expect(button.getAttribute('aria-label')).toBe('Copied')

    // Without clearing the first timer, it would fire 1ms from now.
    await click(button)
    expect(vi.getTimerCount()).toBe(1)
    act(() => {
      vi.advanceTimersByTime(displayMs - 1)
    })
    expect(button.getAttribute('aria-label')).toBe('Copied')

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(button.getAttribute('aria-label')).toBe('Copy code')
  })

  it('clears the pending reset timer on unmount', async () => {
    vi.useFakeTimers()
    const { unmount } = render(
      <BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />
    )
    await click(screen.getByRole('button', { name: 'Copy code' }))
    expect(vi.getTimerCount()).toBe(1)

    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })

  it('logs and stays in the copy state when the clipboard write fails', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'))
    render(<BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" />)

    await click(screen.getByRole('button', { name: 'Copy code' }))

    expect(errorMock).toHaveBeenCalledWith('Failed to copy code', expect.any(Error))
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })

  it('renders no copy button when allowCopy is false', () => {
    render(<BlogPostBody content={fence('const x = 1')} contentType="MARKDOWN" allowCopy={false} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('BlogPostArticle leading title (B-3)', () => {
  it('drops a body heading that repeats the post title and keeps the rest', () => {
    const { container } = render(
      <BlogPostBody
        content={'# My Post\n\nIntro text.\n\n## Real section'}
        contentType="MARKDOWN"
        title="My Post"
      />
    )
    const headings = Array.from(container.querySelectorAll('h2,h3')).map((h) => h.textContent)
    expect(headings).toEqual(['Real section'])
    expect(container.textContent).toContain('Intro text.')
  })

  it('renders every heading when no title is supplied', () => {
    const { container } = render(
      <BlogPostBody content={'# My Post\n\nText'} contentType="MARKDOWN" />
    )
    expect(container.querySelector('h2')?.textContent).toBe('My Post')
  })
})

describe('BlogPostArticle tables and code scrolling (25.1)', () => {
  const mdTable = '| a | b |\n|---|---|\n| 1 | 2 |'
  const html = (c: string) => <BlogPostBody content={c} contentType="HTML" />

  it('A1: markdown table renders in a focusable labelled region', () => {
    const { container } = render(<BlogPostBody content={mdTable} contentType="MARKDOWN" />)
    const wrap = container.querySelector('div.table-scroll')
    expect(wrap?.getAttribute('tabindex')).toBe('0')
    expect(wrap?.getAttribute('role')).toBe('region')
    expect(wrap?.getAttribute('aria-label')).toBe('Table 1')
    expect(wrap?.querySelector('table')).toBeTruthy()
  })

  it('A2: HTML body table gets the same wrapper', () => {
    const { container } = render(html('<table><tr><td>x</td></tr></table>'))
    const wrap = container.querySelector('div.table-scroll')
    expect(wrap?.getAttribute('tabindex')).toBe('0')
    expect(wrap?.getAttribute('role')).toBe('region')
    expect(wrap?.getAttribute('aria-label')).toBe('Table 1')
  })

  it('A3: tabindex and role are stripped from every other element or value', () => {
    const { container } = render(
      html(
        '<p tabindex="0" role="region">x</p>' +
          '<div class="table-scroll" tabindex="5" role="button">y</div>' +
          '<div class="other" tabindex="0" role="region">z</div>'
      )
    )
    const els = container.querySelectorAll('.blog-content > div > *')
    expect(els).toHaveLength(3)
    for (const el of els) {
      expect(el.hasAttribute('tabindex')).toBe(false)
      expect(el.hasAttribute('role')).toBe(false)
    }
  })

  it('A4: fenced code block pre is a tab stop', () => {
    const { container } = render(<BlogPostBody content={fence('x')} contentType="MARKDOWN" />)
    expect(container.querySelector('pre')?.getAttribute('tabindex')).toBe('0')
  })

  it('A5: raw pre in HTML and in markdown non-fence parts is a tab stop; fences stay CodeBlocks', () => {
    const a = render(html('<pre>long</pre>'))
    expect(a.container.querySelector('pre')?.getAttribute('tabindex')).toBe('0')
    cleanup()
    const md = `<pre class="x">raw</pre>\n\n${fence('const a = 1')}`
    const b = render(<BlogPostBody content={md} contentType="MARKDOWN" />)
    const pres = b.container.querySelectorAll('pre')
    expect(pres).toHaveLength(2)
    for (const p of pres) expect(p.getAttribute('tabindex')).toBe('0')
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })

  it('A6: sanitizer negatives', () => {
    const { container } = render(
      html(
        '<pre tabindex="5">a</pre><pre role="region">b</pre>' +
          '<span tabindex="0">c</span><a href="/x" tabindex="0">d</a><code tabindex="0">e</code>'
      )
    )
    const pres = container.querySelectorAll('pre')
    expect(pres[0]?.hasAttribute('tabindex')).toBe(false)
    expect(pres[1]?.hasAttribute('role')).toBe(false)
    for (const sel of ['span', 'a', 'code']) {
      expect(container.querySelector(sel)?.hasAttribute('tabindex')).toBe(false)
    }
  })

  it('A7: a stored table-scroll div is not a region; generated labels stay unique', () => {
    const { container } = render(
      html(
        '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 2">' +
          '<p>not a table</p></div><table><tr><td>x</td></tr></table>'
      )
    )
    const regions = container.querySelectorAll('[role="region"]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.getAttribute('aria-label')).toBe('Table 1')
    expect(regions[0]?.firstElementChild?.tagName).toBe('TABLE')
    expect(container.querySelectorAll('.table-scroll')).toHaveLength(1)
    expect(container.querySelectorAll('[tabindex]')).toHaveLength(1)
  })

  it('A9: a stored region around non-table content in an svg document is not a region', () => {
    // svg makes wrapTables leave the body byte-identical; the keep-hook still refuses
    // a div.table-scroll that has no TABLE child.
    const { container } = render(
      html(
        '<svg><style><div class="table-scroll" tabindex="0" role="region" aria-label="Table 1">' +
          '<p>fake</p></div></style></svg><table><tr><td>x</td></tr></table>'
      )
    )
    expect(container.querySelectorAll('[role="region"]')).toHaveLength(0)
    expect(container.querySelectorAll('[tabindex]')).toHaveLength(0)
    expect(container.querySelector('table')).toBeTruthy()
  })

  it('A8: a nested table in markdown raw HTML is left as written and the article stays intact', () => {
    const md =
      '<table><tr><td><table><tr><td>in</td></tr></table></td></tr></table>\n\n' +
      `after\n\n${fence('x')}`
    const { container } = render(<BlogPostBody content={md} contentType="MARKDOWN" />)
    expect(container.querySelectorAll('div.table-scroll')).toHaveLength(0)
    const inner = container.querySelector('table td table td')
    expect(inner?.textContent).toBe('in')
    const after = Array.from(container.querySelectorAll('p')).find((p) => p.textContent === 'after')
    expect(after).toBeTruthy()
    expect(container.querySelector('table')?.contains(after ?? null)).toBe(false)
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })

  it('A10: foster-parented table content keeps the region on the client render too', () => {
    const { container } = render(
      html('<table><div>stray</div><tr><td>x</td></tr></table><p>after</p>')
    )
    const regions = container.querySelectorAll('[role="region"]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.getAttribute('tabindex')).toBe('0')
    expect(Array.from(regions[0]?.children ?? [], (c) => c.tagName)).toEqual(['DIV', 'TABLE'])
  })
})
