import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const logError = vi.hoisted(() => vi.fn())
vi.mock('@/lib/logger', () => ({
  createContextLogger: () => ({
    error: logError,
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  }),
  logger: { error: logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

import type { BlogBodyPart } from '@/lib/blog-body'
import { postToc } from '@/lib/blog-toc'

const html = (h: string): BlogBodyPart => ({ kind: 'html', mode: 'full', html: h })
const h2s = (names: string[]) =>
  names.map((n) => `<h2 id="user-content-${n.toLowerCase()}">${n}</h2><p>x</p>`).join('')

describe('postToc', () => {
  beforeEach(() => logError.mockClear())

  it('lists four H2s in document order across parts, ignoring code parts', () => {
    const parts: BlogBodyPart[] = [
      html(h2s(['A', 'B'])),
      { kind: 'code', language: 'ts', code: '<h2 id="user-content-z">Z</h2>' },
      html(h2s(['C', 'D'])),
    ]
    expect(postToc(parts)).toEqual([
      { id: 'user-content-a', text: 'A' },
      { id: 'user-content-b', text: 'B' },
      { id: 'user-content-c', text: 'C' },
      { id: 'user-content-d', text: 'D' },
    ])
  })

  it('returns nothing at 3 headings and entries at 4', () => {
    expect(postToc([html(h2s(['A', 'B', 'C']))])).toEqual([])
    expect(postToc([html(h2s(['A', 'B', 'C', 'D']))])).toHaveLength(4)
  })

  it('ignores h2 without a prefixed id and every h3', () => {
    const body =
      h2s(['A', 'B', 'C']) +
      '<h2>Plain</h2><h2 id="other">Other</h2><h3 id="user-content-h3">H3</h3>'
    expect(postToc([html(body)])).toEqual([])
  })

  it('collapses whitespace and skips empty text', () => {
    const body =
      '<h2 id="user-content-x"> <strong>Why</strong>\n it </h2>' +
      '<h2 id="user-content-e">  </h2>' +
      h2s(['A', 'B', 'C'])
    const toc = postToc([html(body)])
    expect(toc).toHaveLength(4)
    expect(toc[0]).toEqual({ id: 'user-content-x', text: 'Why it' })
  })

  it('keeps entity text as text', () => {
    const body = `<h2 id="user-content-a">a &lt;b&gt; &amp; c</h2>${h2s(['B', 'C', 'D'])}`
    expect(postToc([html(body)])[0]?.text).toBe('a <b> & c')
  })

  it('survives 12,000 nested divs', () => {
    const deep = '<div>'.repeat(12000) + h2s(['A', 'B', 'C', 'D']) + '</div>'.repeat(12000)
    expect(() => postToc([html(deep)])).not.toThrow()
  })

  it('logs once and returns [] when extraction throws', () => {
    const bad = {
      kind: 'html',
      mode: 'full',
      get html(): string {
        throw new Error('boom')
      },
    } as unknown as BlogBodyPart
    expect(postToc([bad])).toEqual([])
    expect(logError).toHaveBeenCalledTimes(1)
  })
})
