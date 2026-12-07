import type { Locator, Page } from '@playwright/test'
import { chunkReloadKey } from '../../src/lib/chunk-errors'

/**
 * Helpers for e2e/chunk-recovery.spec.ts. Not a spec: Playwright only collects `*.spec.ts`.
 * The Turbopack runtime retries a failed chunk script once by itself, so "fails once" is
 * invisible to the app and "fails twice" is the first failure safeLazy sees.
 */

const CHUNK_PATH = /\/_next\/static\/chunks\/[^"'\s\\)]+?\.js/g

/**
 * Find the one lazily loaded chunk (not referenced by the document HTML) whose body holds
 * every marker. Call after guardRequests.
 */
export async function findLazyChunk(page: Page, path: string, markers: string[]): Promise<string> {
  const seen = new Map<string, () => Promise<string>>()
  page.on('response', (response) => {
    const { pathname } = new URL(response.url())
    if (pathname.startsWith('/_next/static/chunks/') && pathname.endsWith('.js')) {
      seen.set(pathname, () => response.text())
    }
  })
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  const html = await (await page.request.get(path)).text()
  const inHtml = new Set((html.match(CHUNK_PATH) ?? []).map((p) => p.split('?')[0]))
  const found: string[] = []
  for (const [pathname, body] of seen) {
    if (inHtml.has(pathname)) continue
    const text = await body()
    if (markers.every((marker) => text.includes(marker))) found.push(pathname)
  }
  if (found.length !== 1) {
    throw new Error(
      `findLazyChunk(${path}): expected exactly one lazy chunk containing ${JSON.stringify(markers)}, found ${found.length}: ${found.join(', ')}`,
    )
  }
  return found[0] as string
}

/** Abort the chunk (`times` requests, or every one). Call after guardRequests so it runs first. */
export async function failChunk(page: Page, chunkPath: string, times?: number): Promise<void> {
  await page.route(
    (url) => url.pathname === chunkPath,
    (route) => route.abort('failed'),
    times ? { times } : undefined,
  )
}

/** Main-frame load count; lives in Node so it survives reloads. */
export function countLoads(page: Page): () => number {
  let loads = 0
  page.on('load', () => {
    loads += 1
  })
  return () => loads
}

/** Seed a reload stamp on the current page once (addInitScript would re-seed on every reload). */
export async function stampReload(page: Page, path: string, ageMs: number): Promise<void> {
  await page.evaluate(({ key, age }) => sessionStorage.setItem(key, String(Date.now() - age)), {
    key: chunkReloadKey(path),
    age: ageMs,
  })
}

/** Make only the recovery's own stamp write throw. */
export async function blockReloadStamps(page: Page): Promise<void> {
  await page.addInitScript((prefix) => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith(prefix)) throw new DOMException('blocked', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  }, chunkReloadKey(''))
}

/** Raise a synthetic chunk-load error as an unhandled rejection or a window error. */
export async function throwChunkError(page: Page, via: 'rejection' | 'error'): Promise<void> {
  await page.evaluate((mode) => {
    const e = new Error('Failed to load chunk /_next/static/chunks/e2e-missing.js from module 1')
    e.name = 'ChunkLoadError'
    if (mode === 'rejection') void Promise.reject(e)
    else
      setTimeout(() => {
        throw e
      })
  }, via)
}

export function reloadToast(page: Page): Locator {
  return page
    .locator('[data-sonner-toast]')
    .filter({ hasText: 'A new version of this site is available.' })
}
