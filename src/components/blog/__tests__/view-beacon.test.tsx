// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ViewBeacon } from '../view-beacon'

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true })
})

/** Mounts the beacon for `lead-scoring` in a browser with the given `navigator.webdriver`. */
function mountBeacon(webdriver: boolean) {
  Object.defineProperty(navigator, 'webdriver', { value: webdriver, configurable: true })
  const beacon = vi.fn(() => true)
  Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
  render(<ViewBeacon slug="lead-scoring" />)
  return beacon
}

describe('ViewBeacon', () => {
  it('sends one beacon for the post', () => {
    const beacon = mountBeacon(false)
    expect(beacon).toHaveBeenCalledTimes(1)
    expect(beacon).toHaveBeenCalledWith('/api/blog/lead-scoring/view')
  })

  it('never counts automated browsers (e2e runs)', () => {
    const beacon = mountBeacon(true)
    expect(beacon).not.toHaveBeenCalled()
  })
})
