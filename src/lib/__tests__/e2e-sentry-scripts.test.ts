// @vitest-environment node
// e2e builds and servers must never report to Sentry: the build inlines the
// pulled DSN into the browser bundle, and the standalone server re-reads the
// `.env` that `next build` copies into `.next/standalone/` at runtime, so both
// halves are blanked. Hand-typed equivalents must use `~/.bun/bin/bun` because
// the interactive `bun` wrapper drops empty inline variables.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const scripts = (
  JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }
).scripts

describe('e2e Sentry isolation scripts', () => {
  it('e2e:server builds with blank DSNs, no auth token and the e2e environment', () => {
    expect(scripts['e2e:server']).toBe(
      'NEXT_PUBLIC_SENTRY_DSN= SENTRY_DSN= SENTRY_AUTH_TOKEN= NEXT_PUBLIC_SENTRY_ENVIRONMENT=e2e SENTRY_ENVIRONMENT=e2e bun run build && bun run e2e:serve'
    )
  })

  it('e2e:serve starts the server with blank DSNs and the e2e environment', () => {
    const serve = scripts['e2e:serve'] ?? ''
    expect(serve).toContain('test -d .next/standalone')
    expect(serve).toContain('cp -r .next/static')
    expect(serve).toContain('cp -r public')
    expect(
      serve.endsWith(
        'SENTRY_DSN= NEXT_PUBLIC_SENTRY_DSN= SENTRY_ENVIRONMENT=e2e NODE_OPTIONS="$NODE_OPTIONS --no-experimental-require-module" node .next/standalone/server.js'
      )
    ).toBe(true)
  })
})
