import { act, cleanup, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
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

// jsdom 31.1 added a real window.matchMedia (1024x768), where `(min-width: 64rem)` matches only
// because the default width equals the breakpoint. Every case states its own answer instead.
function stubMatchMedia(initial: boolean) {
  const listeners = new Set<() => void>()
  const mq = {
    matches: initial,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }
  const query = vi.fn(() => mq)
  vi.stubGlobal('matchMedia', query)
  return {
    query,
    listeners,
    set(next: boolean) {
      mq.matches = next
      act(() => {
        for (const fn of listeners) fn()
      })
    },
  }
}

describe('TocCard', () => {
  beforeEach(() => {
    callback = undefined
    observe.mockClear()
    disconnect.mockClear()
    stubMatchMedia(true)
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

describe('TocCard desktop gating', () => {
  beforeEach(() => {
    observe.mockClear()
    disconnect.mockClear()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('does not observe while below lg, observes after the query matches, and cleans up', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const headings = addHeadings([-300, -40, 400, 900])
    const media = stubMatchMedia(false)
    const { unmount } = render(<TocCard entries={entries} />)
    expect(media.query).toHaveBeenCalledWith('(min-width: 64rem)')
    expect(observe).not.toHaveBeenCalled()

    media.set(true)
    expect(observe).toHaveBeenCalledTimes(4)

    media.set(false)
    expect(disconnect).toHaveBeenCalled()

    unmount()
    expect(media.listeners.size).toBe(0)
    headings.remove()
  })

  it('derives the spy line from the 5rem scroll margin at the 14px root', () => {
    const css = readFileSync('src/app/globals.css', 'utf8')
    expect(css).toMatch(/\.blog-content h2 \{\s*scroll-margin-top: 5rem;/)
    const FakeSpy = vi.fn()
    class Spy {
      constructor(_cb: () => void, options: IntersectionObserverInit) {
        FakeSpy(options.rootMargin)
      }
      observe = observe
      disconnect = disconnect
    }
    vi.stubGlobal('IntersectionObserver', Spy)
    stubMatchMedia(true)
    const headings = addHeadings([-300, -40, 400, 900])
    render(<TocCard entries={entries} />)
    expect(FakeSpy).toHaveBeenCalledWith('-70px 0px -65% 0px')
    headings.remove()
  })

  it('counts as displayed and observes when matchMedia is missing', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    vi.stubGlobal('matchMedia', undefined)
    expect(typeof window.matchMedia).toBe('undefined')
    const headings = addHeadings([-300, -40, 400, 900])
    const { container } = render(<TocCard entries={entries} />)
    expect(observe).toHaveBeenCalledTimes(4)
    expect(container.querySelector('[aria-current="location"]')?.textContent).toBe('Heading b')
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
