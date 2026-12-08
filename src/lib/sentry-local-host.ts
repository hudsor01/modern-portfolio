// Dependency-free on purpose: instrumentation-client.ts is a client root in
// no-client-drizzle.test.ts, so this module must import nothing.
// `location.hostname` keeps the brackets for IPv6, hence `[::1]`.

/** Every IPv4 loopback address (127.0.0.0/8). */
const LOOPBACK_V4 = /^127(?:\.\d{1,3}){3}$/

/**
 * True for loopback hosts (localhost, *.localhost, 127.0.0.0/8, [::1]) and the
 * unspecified 0.0.0.0, where the browser SDK must stay off (local and e2e servers).
 */
export function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    LOOPBACK_V4.test(host) ||
    host === '0.0.0.0' ||
    host === '[::1]'
  )
}
