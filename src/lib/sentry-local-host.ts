// Dependency-free on purpose: instrumentation-client.ts is a client root in
// no-client-drizzle.test.ts, so this module must import nothing.
// `location.hostname` keeps the brackets for IPv6, hence `[::1]`.

/** True for loopback hosts, where the browser SDK must stay off (local and e2e servers). */
export function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return (
    host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost')
  )
}
