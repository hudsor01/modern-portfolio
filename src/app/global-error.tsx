'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import * as Sentry from '@sentry/nextjs'
import { isChunkLoadError } from '@/lib/chunk-errors'
import { reloadPage, resolveChunkRecovery } from '@/lib/chunk-recovery'

interface GlobalErrorProps {
  error: Error & { digest?: string }
  reset: () => void
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  const chunkError = isChunkLoadError(error)

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
      Sentry.captureException(error)
    }
    // No provider or Toaster here (this replaces the root layout): guarded hard reload.
    if (chunkError && resolveChunkRecovery(error, 'global-error') === 'reload') reloadPage()
  }, [error, chunkError])

  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground">
        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-screen items-center justify-center p-6"
        >
          <div className="w-full max-w-md space-y-4 text-center">
            <h1 className="text-2xl font-semibold">Something went wrong</h1>
            <p className="text-sm text-muted-foreground">
              Please refresh the page or try again in a moment.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                // A reset re-renders with the same missing chunk; a hard reload fetches the current deployment.
                onClick={() => (chunkError ? reloadPage() : reset())}
                className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              >
                Try again
              </button>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium"
              >
                Go home
              </Link>
            </div>
            {process.env.NODE_ENV === 'development' && error?.message ? (
              <pre className="rounded-md border border-border bg-muted p-3 text-left text-xs text-muted-foreground">
                {error.message}
              </pre>
            ) : null}
          </div>
        </main>
      </body>
    </html>
  )
}
