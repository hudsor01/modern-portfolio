// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'

/**
 * The DOMPurify keep-hook on its own, through the real render chain: BlogPostBody
 * renders the parts, then BlogPostArticle's client pass sanitizes them (this jsdom
 * environment's window). wrapTables is replaced by the identity here, so stored
 * `div.table-scroll` markup reaches the sanitizer exactly as written: the hook must
 * not rely on wrapTables having stripped it.
 */
// BlogPostBody's server sanitizer is 'server-only'; the render here runs it as the server would.
vi.mock('server-only', () => ({}))
vi.mock('@/lib/table-scroll', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/table-scroll')>()
  return { ...actual, wrapTables: (html: string) => html }
})
vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

import { BlogPostBody } from '../blog-post-body'

const ATTRS = 'class="table-scroll" tabindex="0" role="region" aria-label="Table 1"'
const TABLE = '<table><tr><td>x</td></tr></table>'

function sanitized(body: string): Element {
  const { container } = render(<BlogPostBody content={body} contentType="HTML" />)
  const div = container.querySelector('.blog-content > div > div.table-scroll')
  if (!div) throw new Error('div.table-scroll missing from the sanitized output')
  return div
}

describe('keepTableScrollAttrs', () => {
  it('keeps tabindex and role on a div.table-scroll with a direct table child', () => {
    for (const inner of [TABLE, `<p>foster-parented</p>${TABLE}`, `${TABLE}${TABLE}`]) {
      const div = sanitized(`<div ${ATTRS}>${inner}</div>`)
      expect(div.getAttribute('tabindex'), inner).toBe('0')
      expect(div.getAttribute('role'), inner).toBe('region')
      expect(div.getAttribute('aria-label'), inner).toBe('Table 1')
    }
  })

  it('drops them from a div.table-scroll with no direct table child', () => {
    for (const inner of ['<p>fake</p>', '', 'text only', '<div><table></table></div>']) {
      const div = sanitized(`<div ${ATTRS}>${inner}</div>`)
      expect(div.hasAttribute('tabindex'), inner).toBe(false)
      expect(div.hasAttribute('role'), inner).toBe(false)
    }
  })

  it('drops them from the svg style repro when the scanner is bypassed', () => {
    const { container } = render(
      <BlogPostBody
        content={`<svg><style><div ${ATTRS}><p>fake</p></div></style></svg><div ${ATTRS}>${TABLE}</div>`}
        contentType="HTML"
      />
    )
    const regions = container.querySelectorAll('[role="region"]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.firstElementChild?.tagName).toBe('TABLE')
    expect(container.querySelectorAll('[tabindex]')).toHaveLength(1)
  })
})
