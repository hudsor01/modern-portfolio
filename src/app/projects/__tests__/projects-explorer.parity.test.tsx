// @vitest-environment jsdom
// Client-vs-prerender parity, alone in its realm. Order matters: React's Fizz renderer sets
// `_currentRenderer` on every context it provides and never restores it
// (react-dom-server.node.development.js:6686-6730), while the client reconciler restores it on
// pop (react-dom-client.development.js:5760-5777). A client render after the prerender in the same
// realm therefore warns. So every client render runs first, cleanup() unmounts them, and the
// prerender runs last. Never add a client render after the prerender.
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { prerenderWithQuery } from '@/lib/__tests__/_shared/prerender'
import { ProjectsPageContent } from '../_components/projects-page-content'
import {
  cardWrappers,
  catalog,
  expectNoFade,
  renderLive,
  resetLocation,
} from './_projects-explorer'

afterEach(resetLocation)

describe('ProjectsExplorer (live)', () => {
  it('renders no entrance fade, and matches the prerendered card markup on the bare URL', async () => {
    // useId values and SSR text-node separators (<!-- -->) differ; everything else must match.
    const markup = (w: Element) =>
      w.outerHTML.replace(/_r_[0-9a-z]+_/gi, '_r_').replaceAll('<!-- -->', '')
    const live = renderLive('')
    const bare = cardWrappers(live.container)
    expectNoFade(bare)
    const bareMarkup = bare.map(markup)
    live.unmount()
    renderLive('?category=bogus')
    expectNoFade(cardWrappers(document.body))
    renderLive('?search=forecast')
    expectNoFade(cardWrappers(document.body))

    cleanup()

    const { html } = await prerenderWithQuery('', <ProjectsPageContent initialProjects={catalog} />)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const fallback = cardWrappers(doc)
    // The shell sorts the catalog; the live list here is unsorted, so compare as sets.
    expect(fallback.map(markup).sort()).toEqual(bareMarkup.sort())
  })
})
