/**
 * Browser entry for the TOC fixture (bundled by `bun build`, never imported at runtime):
 * hydrates the real TocCard onto the fixture's server markup and records every error
 * React reports, so the spec can require none.
 */
import { createElement, type ReactNode, useEffect } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { TocCard } from '../../src/components/blog/toc-card'

export interface TocIslandGlobals {
  __tocEntries: { id: string; text: string }[]
  __tocIslandReady: boolean
  __tocIslandErrors: string[]
}

const w = window as unknown as Window & TocIslandGlobals
w.__tocIslandReady = false
w.__tocIslandErrors = []
const push = (error: unknown) => w.__tocIslandErrors.push(String(error))

// Renders no DOM. A parent's effect runs after its child's, so ready means TocCard's
// observer is attached.
function Ready({ children }: { children: ReactNode }) {
  useEffect(() => {
    w.__tocIslandReady = true
  }, [])
  return children
}

const wrapper = document.querySelector('nav[aria-labelledby="post-toc-label"]')?.parentElement
if (wrapper) {
  hydrateRoot(wrapper, createElement(Ready, null, createElement(TocCard, { entries: w.__tocEntries })), {
    onRecoverableError: push,
    onCaughtError: push,
    onUncaughtError: push,
  })
} else {
  push('no table of contents wrapper in the document')
}
