// Shared config for the three Sentry runtime entry points. The entry points must
// stay separate, and each must call Sentry.init() ITSELF so it resolves its own
// runtime SDK at bundle time (@sentry/node for server, @sentry/vercel-edge for
// edge, browser for client):
//
//   server  -> sentry.server.config.ts   (loaded by src/instrumentation.ts register())
//   edge    -> sentry.edge.config.ts     (loaded by src/instrumentation.ts register())
//   browser -> instrumentation-client.ts (loaded by Next.js directly)
//
// The browser one is NOT `sentry.client.config.ts` — @sentry/nextjs no longer
// auto-loads that filename. See the Sentry section in CLAUDE.md.
//
// This module therefore holds NO runtime `@sentry/*` import and no Node/browser/
// edge API, so all three runtimes — including the client bundle — import it
// safely; it only supplies pure helpers and a plain options object. The one
// `import type` below is erased at compile time and pulls in no SDK.

import type { EdgeOptions, ExhaustiveDataCollection, NodeOptions } from '@sentry/nextjs'

/**
 * Parse a 0–1 sample-rate env var: clamp to [0,1], fall back when unset/NaN.
 */
export const parseSampleRate = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback

  const parsed = Number.parseFloat(value)
  if (Number.isNaN(parsed)) return fallback

  return Math.min(1, Math.max(0, parsed))
}

/**
 * Resolve the Sentry `environment` tag.
 *
 * Prefers an explicit label, except that `production` is only honoured on a
 * Vercel deployment (`VERCEL_ENV` / `NEXT_PUBLIC_VERCEL_ENV` set): a `.env`
 * pulled from Vercel must not make a local or e2e server report as production
 * (Sentry issues H/J). Any other explicit label (e2e builds set `e2e`) wins.
 * Then Vercel's own `VERCEL_ENV`
 * (`production` | `preview` | `development`). Using `VERCEL_ENV` is what keeps
 * preview-deploy noise separable from real production traffic in the Sentry UI —
 * both build with `NODE_ENV=production`, so `NODE_ENV` alone would label them
 * identically.
 *
 * Without either, the process is not a Vercel deployment: a production build
 * served locally (`bun start`, the e2e standalone server) reports as `local`,
 * never `production`, so its errors (a local DB outage, say) cannot pose as
 * production incidents. `next dev` keeps `development`.
 */
export const resolveEnvironment = (
  explicit: string | undefined,
  vercelEnv: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV
): string => {
  if (explicit && !(explicit === 'production' && !vercelEnv)) return explicit
  if (vercelEnv) return vercelEnv
  return nodeEnv === 'production' ? 'local' : nodeEnv || 'development'
}

/**
 * Whether the server/edge SDK may send anything.
 *
 * Only a Vercel deployment (`VERCEL_ENV` set at runtime) reports. A server on a
 * developer machine or CI never does — the server-side twin of the browser's
 * localhost guard (D-10). Blanking `SENTRY_DSN` at runtime is not enough there:
 * Next inlines `NEXT_PUBLIC_SENTRY_DSN` into the server bundle at build time, so a
 * plain `bun run build` served by `e2e:serve` still reported its local DB-less
 * failures (issues T, V, W, X, Y, Z, 10, 11: ~1,000 `e2e` events, 2026-12-08/09).
 */
export const serverSentryEnabled = (
  dsn: string | undefined,
  vercelEnv: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV
): boolean => Boolean(dsn) && Boolean(vercelEnv) && nodeEnv !== 'test'

// Headers whose values identify the client (IPs, proxies, auth'd user). Mirrors
// the deny list Sentry documents for reproducing the v10 `sendDefaultPii: false`
// behaviour under v11's `dataCollection`.
const IDENTIFYING_KEYS = ['forwarded', '-ip', 'remote-', 'via', '-user']

/**
 * Resolve Sentry's `dataCollection` option from the `*_SEND_DEFAULT_PII` env flag.
 *
 * SDK v11 removed `sendDefaultPii` and made the replacement PERMISSIVE by default:
 * leaving `dataCollection` unset now collects cookies, request/response bodies,
 * user info and DB query data. So "off" must be spelled out — this is Sentry's
 * documented v10-equivalent baseline. `'true'` returns `undefined`, i.e. the v11
 * default, which Sentry documents as matching v10 `sendDefaultPii: true`.
 * Ref: https://github.com/getsentry/sentry-javascript/blob/develop/MIGRATION.md
 *
 * The literal ends in `satisfies ExhaustiveDataCollection`, which requires every
 * option the SDK knows. An SDK minor that adds a collecting option therefore fails
 * `bun run typecheck` / `next build` until it is set here, instead of silently
 * widening what leaves the site. `stackFrameVariables` is off because local
 * variable values can carry request or form data; `frameContextLines` keeps
 * Sentry's default of 5 (source lines around a frame, no personal data).
 * Ref: https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#dataCollection
 */
export const resolveDataCollection = (sendDefaultPii: string | undefined) =>
  sendDefaultPii === 'true'
    ? undefined
    : ({
        userInfo: false,
        cookies: false,
        httpHeaders: {
          request: { deny: IDENTIFYING_KEYS },
          response: { deny: IDENTIFYING_KEYS },
        },
        httpBodies: [],
        urlQueryParams: { deny: IDENTIFYING_KEYS },
        genAI: { inputs: false, outputs: false },
        mcp: { inputs: false, outputs: false },
        databaseQueryData: false,
        queues: false,
        graphQL: { document: false, variables: false },
        stackFrameVariables: false,
        frameContextLines: 5,
      } satisfies ExhaustiveDataCollection)

// Next.js throws sentinels for redirect()/notFound()/HTTP-error control flow.
// These are not bugs and would otherwise drown real errors. Server + edge share
// this set; the client config ignores its own browser-specific subset inline.
const NEXTJS_CONTROL_FLOW_ERRORS = [
  /^NEXT_REDIRECT/,
  /^NEXT_NOT_FOUND$/,
  /^NEXT_HTTP_ERROR_FALLBACK$/,
]

/**
 * Sentry.init options shared verbatim by the server and edge runtimes (same
 * config, different SDK). Returned as a plain object so each config file calls
 * `Sentry.init(serverRuntimeSentryOptions())` itself — keeping the
 * @sentry/nextjs import, and thus the runtime SDK resolution, in the per-runtime
 * entry point rather than in this shared module.
 */
export const serverRuntimeSentryOptions = () => {
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN

  return {
    dsn,
    enabled: serverSentryEnabled(dsn, process.env.VERCEL_ENV),
    environment: resolveEnvironment(process.env.SENTRY_ENVIRONMENT, process.env.VERCEL_ENV),
    // Full tracing — span quota is separate from the error quota, so sampling at
    // 1 cannot cause errors to be dropped. Dial down via env if span volume ever
    // becomes a cost problem.
    tracesSampleRate: parseSampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE, 1),
    // No profiling option: SDK v11 removed per-transaction `profilesSampleRate`,
    // and session profiling (`profileSessionSampleRate`) needs the extra
    // `@sentry/profiling-node` package, so it stays off by omission.
    // No `enableLogs` either: v11 removed it — logs are captured because each
    // runtime adds `consoleLoggingIntegration`.
    dataCollection: resolveDataCollection(process.env.SENTRY_SEND_DEFAULT_PII),
    ignoreErrors: [...NEXTJS_CONTROL_FLOW_ERRORS],
    // `satisfies` restores the excess-property check that spreading this object
    // into `Sentry.init({...})` loses — without it, options an SDK major removes
    // (as v11 did with profilesSampleRate/enableLogs/sendDefaultPii) become
    // silent no-ops instead of type errors.
  } satisfies NodeOptions & EdgeOptions
}
