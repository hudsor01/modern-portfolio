import { beforeEach, describe, expect, it, vi } from 'vitest'

const { errorMock } = vi.hoisted(() => ({ errorMock: vi.fn() }))

vi.mock('../blog-heading-ids', () => ({
  addHeadingIds: () => {
    throw new RangeError('Maximum call stack size exceeded')
  },
}))

import { renderBlogBody } from '../blog-body'

describe('renderBlogBody when heading ids cannot be generated', () => {
  beforeEach(() => errorMock.mockClear())

  it('renders HTML bodies without ids and logs', () => {
    const parts = renderBlogBody({
      content: '<p>x</p><h2>A</h2>',
      contentType: 'HTML',
      onHeadingIdError: errorMock,
    })
    expect(parts).toEqual([{ kind: 'html', mode: 'full', html: '<p>x</p><h2>A</h2>' }])
    expect(errorMock).toHaveBeenCalledTimes(1)
    expect(errorMock.mock.calls[0]?.[0]).toBeInstanceOf(RangeError)
  })

  it('renders markdown bodies without ids and logs', () => {
    const parts = renderBlogBody({
      content: '# A\n\ntext',
      contentType: 'MARKDOWN',
      onHeadingIdError: errorMock,
    })
    const html = parts.map((p) => (p.kind === 'html' ? p.html : '')).join('')
    expect(html).toContain('<h2')
    expect(html).not.toContain(' id=')
    expect(errorMock).toHaveBeenCalledTimes(1)
  })

  it('still renders when no error callback is given', () => {
    expect(renderBlogBody({ content: '<h2>A</h2>', contentType: 'HTML' })).toEqual([
      { kind: 'html', mode: 'full', html: '<h2>A</h2>' },
    ])
  })
})
