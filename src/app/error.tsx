'use client'

import { useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { isChunkLoadError } from '@/lib/chunk-errors'
import { reportChunkFailure } from '@/lib/chunk-recovery'
import { RefreshCw, AlertTriangle } from 'lucide-react'

export default function ErrorPage({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string }
  reset: () => void
}>) {
  useEffect(() => {
    Sentry.captureException(error)
    // A route-segment chunk that fails during a client navigation throws during render and lands
    // here; ChunkRecoveryProvider in the root layout reloads once or shows the Reload toast.
    if (isChunkLoadError(error)) reportChunkFailure(error, 'error-boundary')
  }, [error])

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex items-center justify-center min-h-screen p-4 bg-background"
    >
      <div className="w-full max-w-md text-center">
        <Card padding="lg">
          <div className="flex items-center justify-center w-16 h-16 mx-auto mb-6 bg-destructive/10 rounded-full">
            <AlertTriangle className="w-8 h-8 text-destructive" />
          </div>

          <h1 className="mb-4">Something went wrong</h1>

          <p className="mb-8">
            We're sorry, but something unexpected happened. Please try again or contact support if
            the problem persists.
          </p>

          <div className="space-y-4">
            <Button onClick={reset} className="w-full" size="lg">
              <RefreshCw className="w-4 h-4 mr-2" />
              Try Again
            </Button>

            <Button
              onClick={() => (window.location.href = '/')}
              variant="outline"
              className="w-full"
              size="lg"
            >
              Go Home
            </Button>
          </div>
        </Card>
      </div>
    </main>
  )
}
