// Pure helpers for MON-03 chunk-failure recovery. Dependency-free so client
// modules, global-error and e2e helpers can import them. The Turbopack runtime
// retries a failed chunk script once itself, then rejects with name
// 'ChunkLoadError' (message 'Failed to load chunk ... from module ...'). The
// module-factory error is deterministic deploy skew that only a reload fixes.

/** One automatic reload per path per this window. */
export const RELOAD_WINDOW_MS = 10 * 60 * 1000

export type ChunkRecovery = 'reload' | 'prompt'

const CHUNK_ERROR_PATTERNS: RegExp[] = [
  /Failed to load chunk\b/i,
  /Loading (?:CSS )?chunk [\w-]+ failed/i,
  /Chunk load failed/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /module factory is not available/i,
]

const FACTORY_PATTERN = /module factory is not available/i

function read(value: unknown): { name: string; message: string } {
  if (typeof value === 'string') return { name: '', message: value }
  if (value !== null && typeof value === 'object') {
    const record = value as { name?: unknown; message?: unknown }
    return {
      name: typeof record.name === 'string' ? record.name : '',
      message: typeof record.message === 'string' ? record.message : '',
    }
  }
  return { name: '', message: '' }
}

function causeOf(value: unknown): unknown {
  if (value !== null && typeof value === 'object') {
    return (value as { cause?: unknown }).cause
  }
  return undefined
}

function matches(value: unknown, test: (name: string, message: string) => boolean): boolean {
  const { name, message } = read(value)
  if (test(name, message)) return true
  const cause = read(causeOf(value))
  return test(cause.name, cause.message)
}

/** True for any known chunk-load failure wording, checking one level of `cause`. */
export function isChunkLoadError(error: unknown): boolean {
  return matches(
    error,
    (name, message) =>
      name === 'ChunkLoadError' || CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))
  )
}

/** Our own static assets: every chunk this app loads is served from here. */
const OWN_CHUNK_PATH = '/_next/static/'

/**
 * Stricter test for errors caught by the window listeners, which also see other
 * scripts' failures (analytics, extensions, third-party ESM). Only the Turbopack
 * runtime's own failures count there: a `ChunkLoadError`, the module-factory skew
 * error, or any chunk wording that names one of our `/_next/static/` files.
 * Turbopack loads chunks with script tags, so the browser's dynamic-import wording
 * only reaches us through someone else's `import()`.
 */
export function isOwnChunkLoadError(error: unknown): boolean {
  return matches(
    error,
    (name, message) =>
      name === 'ChunkLoadError' ||
      FACTORY_PATTERN.test(message) ||
      (message.includes(OWN_CHUNK_PATH) &&
        CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message)))
  )
}

/** True only for the Turbopack "module factory is not available" skew error. */
export function isModuleFactoryMissing(error: unknown): boolean {
  return matches(error, (_name, message) => FACTORY_PATTERN.test(message))
}

/** Paths holding user input (the form, the tools) never auto-reload. */
export function isStatefulPath(pathname: string): boolean {
  return pathname === '/contact' || pathname.startsWith('/tools/')
}

/** sessionStorage key holding the last reload timestamp for a path. */
export function chunkReloadKey(pathname: string): string {
  return `chunk-reload:${pathname}`
}

/**
 * 'reload' at most once per path per RELOAD_WINDOW_MS; the timestamp is written
 * before returning so a persistent failure can never loop. Anything doubtful
 * (stateful path, no/throwing storage, bad or future timestamp) is 'prompt'.
 */
export function decideChunkRecovery(input: {
  pathname: string
  now: number
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
}): ChunkRecovery {
  const { pathname, now, storage } = input
  if (isStatefulPath(pathname) || storage === null) return 'prompt'
  try {
    const key = chunkReloadKey(pathname)
    const raw = storage.getItem(key)
    if (raw !== null) {
      const last = Number(raw)
      if (!Number.isFinite(last) || last > now || now - last < RELOAD_WINDOW_MS) return 'prompt'
    }
    storage.setItem(key, String(now))
    return 'reload'
  } catch {
    return 'prompt'
  }
}
