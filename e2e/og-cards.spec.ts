import { expect, test, type APIResponse } from '@playwright/test'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'

const KEYS = [
  'home',
  'about',
  'blog',
  'tools',
  'pipeline-coverage-calculator',
  'revops-maturity-scorecard',
  'projects',
  'resume',
  'contact',
  'privacy',
] as const

const DAY = 'public, s-maxage=86400, stale-while-revalidate=604800'
const FALLBACK = 'public, s-maxage=60'

async function png(res: APIResponse) {
  const body = await res.body()
  return { body, width: body.readUInt32BE(16), height: body.readUInt32BE(20) }
}

test.describe('/api/og served cards', () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'checked once, on chromium')
  })

  for (const key of KEYS) {
    test(`?page=${key} is a 1200x630 PNG`, async ({ request }) => {
      const res = await request.get(`/api/og?page=${key}`)
      expect(res.status()).toBe(200)
      expect(res.headers()['content-type']).toMatch(/^image\/png/)
      expect(res.headers()['cache-control']).toBe(DAY)
      const { width, height } = await png(res)
      expect([width, height]).toEqual([1200, 630])
    })
  }

  test('free text and unknown keys answer the home card byte for byte', async ({ request }) => {
    const home = (await png(await request.get('/api/og?page=home'))).body
    const variants = [
      '/api/og?title=Forged&subtitle=Forged&category=Forged',
      '/api/og?page=__proto__',
      '/api/og?page=constructor',
      `/api/og?page=${'a'.repeat(61)}`,
      '/api/og?page=nope',
    ]
    for (const url of variants) {
      const res = await request.get(url)
      expect(res.status(), url).toBe(200)
      expect((await res.body()).equals(home), url).toBe(true)
    }
  })

  test('title is ignored next to a valid key', async ({ request }) => {
    const plain = (await png(await request.get('/api/og?page=about'))).body
    const forged = (await png(await request.get('/api/og?page=about&title=Forged'))).body
    expect(forged.equals(plain)).toBe(true)
  })

  test('unknown or malformed post slugs fall back with the short cache', async ({ request }) => {
    const card = await request.get('/api/og?post=no-such-post-41&variant=card')
    expect(card.status()).toBe(200)
    expect(card.headers()['content-type']).toMatch(/^image\/png/)
    expect(card.headers()['cache-control']).toBe(FALLBACK)
    const cardPng = await png(card)
    expect([cardPng.width, cardPng.height]).toEqual([1200, 750])

    for (const url of ['/api/og?post=no-such-post-41', '/api/og?post=BAD%20SLUG']) {
      const res = await request.get(url)
      expect(res.status(), url).toBe(200)
      expect(res.headers()['cache-control'], url).toBe(FALLBACK)
      const dims = await png(res)
      expect([dims.width, dims.height], url).toEqual([1200, 630])
    }
  })

  test('a published post gets its card with the day-long cache', async ({ request }) => {
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
    const list = await request.get('/api/blog?limit=1')
    const { data } = (await list.json()) as { data: Array<{ slug: string }> }
    const slug = data[0]?.slug
    test.skip(!slug, NEEDS_DATABASE)

    const card = await request.get(`/api/og?post=${slug}&variant=card`)
    expect(card.status()).toBe(200)
    expect(card.headers()['cache-control']).toBe(DAY)
    const cardPng = await png(card)
    expect([cardPng.width, cardPng.height]).toEqual([1200, 750])

    const share = await png(await request.get(`/api/og?post=${slug}`))
    expect([share.width, share.height]).toEqual([1200, 630])
  })
})
