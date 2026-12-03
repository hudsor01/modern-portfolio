// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

// Zod 4 probes `new Function('')` for JIT; under our CSP (no 'unsafe-eval') that is
// a reported violation on /contact. contact-schemas.ts, the module the contact form
// loads in the browser, must turn the JIT off.
describe('schemas in the browser', () => {
  it('disables zod JIT so no eval probe runs under the CSP', async () => {
    await import('@/lib/contact-schemas')
    expect(z.config().jitless).toBe(true)
  })

  it('schemas.ts imports contact-schemas so the shared module gets the same config', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/schemas.ts'), 'utf8')
    expect(source).toMatch(/from '\.\/contact-schemas'/)
  })
})
