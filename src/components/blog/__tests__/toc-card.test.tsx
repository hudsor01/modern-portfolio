import { act, cleanup, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TocCard } from '../toc-card'
import { TocDisclosure } from '../toc-list'

const entries = ['a', 'b', 'c', 'd'].map((n) => ({
  id: `user-content-${n}`,
  text: `Heading ${n}`,
}))

let callback: (() => void) | undefined
const observe = vi.fn()
const disconnect = vi.fn()

class FakeObserver {
  constructor(cb: () => void) {
    callback = cb
  }
  observe = observe
  disconnect = disconnect
}

function addHeadings(tops: number[]) {
  const els = entries.map((entry, i) => {
    const el = document.createElement('h2')
    el.id = entry.id
    el.getBoundingClientRect = () => ({ top: tops[i] }) as DOMRect
    document.body.append(el)
    return el
  })
  return {
    set(next: number[]) {
      els.forEach((el, i) => {
        el.getBoundingClientRect = () => ({ top: next[i] }) as DOMRect
      })
    },
    remove() {
      for (const el of els) el.remove()
    },
  }
}

describe('TocCard', () => {
  beforeEach(() => {
    callback = undefined
    observe.mockClear()
    disconnect.mockClear()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('renders the labelled nav, focusable region and list with no aria-current', () => {
    const html = renderToStaticMarkup(<TocCard entries={entries} />)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelector('nav[aria-labelledby="post-toc-label"]')).not.toBeNull()
    expect(doc.querySelector('p#post-toc-label')?.textContent).toBe('On this page')
    const region = doc.querySelector(
      'div[role="region"][tabindex="0"][aria-label="Table of contents"]'
    )
    expect(region?.querySelector(':scope > ol')).not.toBeNull()
    const links = [...doc.querySelectorAll('ol li a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(entries.map((e) => `#${e.id}`))
    expect(links.map((a) => a.textContent)).toEqual(entries.map((e) => e.text))
    expect(html).not.toContain('aria-current')
    for (const li of doc.querySelectorAll('ol li')) expect(li.className).toContain('border-l-2')
  })

  it('does not throw and marks nothing without IntersectionObserver', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const { container } = render(<TocCard entries={entries} />)
    expect(container.querySelector('[aria-current]')).toBeNull()
  })

  it('marks the last heading above the line, clears above the first, disconnects', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const headings = addHeadings([-300, -40, 400, 900])
    const { container, unmount } = render(<TocCard entries={entries} />)
    expect(observe).toHaveBeenCalledTimes(4)
    const current = container.querySelectorAll('[aria-current="location"]')
    expect(current).toHaveLength(1)
    const link = current[0] as HTMLElement
    expect(link.textContent).toBe('Heading b')
    expect(link.className).toContain('text-foreground')
    expect(link.parentElement?.className).toContain('border-primary')
    expect(link.parentElement?.className).toContain('bg-muted')
    const others = [...container.querySelectorAll('li')].filter((li) => li !== link.parentElement)
    for (const li of others) expect(li.className).toContain('border-transparent')
    for (const a of container.querySelectorAll('a:not([aria-current])'))
      expect(a.className).toContain('text-muted-foreground')

    headings.set([200, 400, 600, 900])
    act(() => callback?.())
    expect(container.querySelector('[aria-current]')).toBeNull()

    unmount()
    expect(disconnect).toHaveBeenCalled()
    headings.remove()
  })

  it('re-renders only when the current id changes', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const headings = addHeadings([-300, -40, 400, 900])
    const { container } = render(<TocCard entries={entries} />)
    const link = container.querySelector('[aria-current]') as HTMLElement
    const observerNode = new MutationObserver(() => {})
    observerNode.observe(container, { attributes: true, subtree: true, childList: true })
    act(() => callback?.())
    act(() => callback?.())
    expect(observerNode.takeRecords()).toHaveLength(0)
    expect(container.querySelector('[aria-current]')).toBe(link)
    observerNode.disconnect()
    headings.remove()
  })
})

describe('TocDisclosure', () => {
  it('renders a closed details with the same links and no region or current row', () => {
    const html = renderToStaticMarkup(<TocDisclosure entries={entries} />)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const details = doc.querySelector('details')
    expect(details).not.toBeNull()
    expect(details?.hasAttribute('open')).toBe(false)
    const summary = details?.querySelector('summary')
    expect(summary?.textContent).toContain('On this page')
    expect(summary?.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(doc.querySelector('nav[aria-label="Table of contents"]')).not.toBeNull()
    expect([...doc.querySelectorAll('ol li a')].map((a) => a.getAttribute('href'))).toEqual(
      entries.map((e) => `#${e.id}`)
    )
    expect(html).not.toContain('role="region"')
    expect(html).not.toContain('aria-current')
  })
})
