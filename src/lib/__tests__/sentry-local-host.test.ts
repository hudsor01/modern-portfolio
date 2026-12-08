// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isLocalHostname } from '../sentry-local-host'

describe('isLocalHostname', () => {
  it.each([
    'localhost',
    'LOCALHOST',
    'localhost.',
    '127.0.0.1',
    '127.0.0.10',
    '127.1.2.3',
    '0.0.0.0',
    '[::1]',
    'a.localhost',
    'app.dev.localhost',
  ])('treats %s as local', (host) => {
    expect(isLocalHostname(host)).toBe(true)
  })

  it.each([
    'richardwhudsonjr.com',
    'notlocalhost.com',
    'localhost.evil.com',
    '127.0.0.1.evil.com',
    '1270.0.0.1',
    '10.0.0.5',
    'modern-portfolio-abc.vercel.app',
    '',
  ])('treats %s as not local', (host) => {
    expect(isLocalHostname(host)).toBe(false)
  })
})
