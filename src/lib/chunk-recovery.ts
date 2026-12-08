// Client-side chunk-failure plumbing shared by safeLazy, the error boundaries
// and ChunkRecoveryProvider. The decision itself is pure, in chunk-errors.ts.
import { captureMessage } from '@sentry/nextjs'
import { type ChunkRecovery, decideChunkRecovery } from '@/lib/chunk-errors'

export type ChunkFailureSource = 'listener' | 'error-boundary' | 'global-error' | 'lazy'

type FailureHandler = (error: unknown, source: ChunkFailureSource, label?: string) => void

const MESSAGE_MAX = 300

/** The single reload call site (same URL, no query marker), so tests can mock it. */
export function reloadPage(): void {
  window.location.reload()
}

function sessionStorageOrNull(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    // Safari private mode or blocked storage.
    return null
  }
}

function messageOf(error: unknown): string {
  const text =
    error instanceof Error ? error.message : typeof error === 'string' ? error : String(error)
  return text.slice(0, MESSAGE_MAX)
}

/**
 * Report a chunk failure outcome to Sentry as a tagged warning. The text differs
 * from safeLazy's old 'Chunk load failed' so these group apart. Sentry's fetch
 * transport uses keepalive, so a reload right after this call keeps the event.
 */
export function captureChunkRecovery(
  outcome: ChunkRecovery | 'retry' | 'exhausted',
  details: { error: unknown; source: ChunkFailureSource; label?: string }
): void {
  captureMessage('Chunk failure recovery', {
    level: 'warning',
    tags: { chunk_recovery: outcome, path: window.location.pathname },
    extra: { source: details.source, label: details.label, error: messageOf(details.error) },
  })
}

/** Decide, report, and return the outcome. Never reloads itself; callers act on it. */
export function resolveChunkRecovery(
  error: unknown,
  source: ChunkFailureSource,
  label?: string
): ChunkRecovery {
  const outcome = decideChunkRecovery({
    pathname: window.location.pathname,
    now: Date.now(),
    storage: sessionStorageOrNull(),
  })
  captureChunkRecovery(outcome, { error, source, label })
  return outcome
}

// The provider registers in a passive effect, which can run after a child's lazy
// import has already failed (child effects run first), so the first failure is
// queued. Only one is held: later ones lead to the same decision and safeLazy
// has already reported each as 'exhausted'.
let handler: FailureHandler | undefined
let pending: { error: unknown; source: ChunkFailureSource; label?: string } | undefined

/** Register the single failure handler; delivers a queued failure once. Returns unsubscribe. */
export function onChunkFailure(h: FailureHandler): () => void {
  handler = h
  if (pending) {
    const queued = pending
    pending = undefined
    h(queued.error, queued.source, queued.label)
  }
  return () => {
    if (handler === h) handler = undefined
  }
}

/** Hand a failure from non-React code to the provider, queueing it if none is registered. */
export function reportChunkFailure(
  error: unknown,
  source: ChunkFailureSource,
  label?: string
): void {
  if (handler) {
    handler(error, source, label)
  } else if (!pending) {
    pending = { error, source, label }
  }
}
