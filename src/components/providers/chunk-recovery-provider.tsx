'use client'

import type React from 'react'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { isChunkLoadError, isOwnChunkLoadError } from '@/lib/chunk-errors'
import {
  type ChunkFailureSource,
  onChunkFailure,
  reloadPage,
  resolveChunkRecovery,
} from '@/lib/chunk-recovery'

function showReloadToast() {
  toast('A new version of this site is available.', {
    id: 'chunk-recovery',
    duration: Infinity,
    action: (
      <Button size="sm" onClick={reloadPage}>
        Reload
      </Button>
    ),
  })
}

/**
 * Page-level chunk-failure recovery (MON-03). Reloads once on stateless routes,
 * otherwise shows the persistent Reload toast.
 *
 * The effect runs after the Toaster's subscribe effect because the Toaster is a
 * descendant (child passive effects run first); Sonner 2.0.8 also replays active
 * toasts on subscribe, so a toast is not lost either way.
 *
 * One failure can arrive from the window listener, error.tsx and safeLazy, hence
 * the `reloading` flag, the `handled` WeakSet and the fixed toast id.
 *
 * Accepted gap: failures before hydration (initial scripts, before this effect
 * runs) are not seen here. Turbopack retries each chunk once, first-load chunks
 * are pinned by Skew Protection, and the observed failures were lazy chart loads
 * after hydration.
 */
export function ChunkRecoveryProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let reloading = false
    const handled = new WeakSet<object>()

    const handle = (error: unknown, source: ChunkFailureSource, label?: string) => {
      if (reloading) return
      // The window listeners also see other scripts' failures, so they accept only
      // the runtime's own chunk errors; error.tsx and safeLazy pass ours already.
      const isChunk = source === 'listener' ? isOwnChunkLoadError : isChunkLoadError
      if (!isChunk(error)) return
      if (error !== null && typeof error === 'object') {
        if (handled.has(error)) return
        handled.add(error)
      }
      const outcome = resolveChunkRecovery(error, source, label)
      if (outcome === 'reload') {
        reloading = true
        reloadPage()
      } else {
        showReloadToast()
      }
    }

    const offBus = onChunkFailure(handle)
    const onRejection = (event: PromiseRejectionEvent) => handle(event.reason, 'listener')
    const onError = (event: ErrorEvent) => handle(event.error ?? event.message, 'listener')
    window.addEventListener('unhandledrejection', onRejection)
    window.addEventListener('error', onError)

    return () => {
      window.removeEventListener('unhandledrejection', onRejection)
      window.removeEventListener('error', onError)
      offBus()
    }
  }, [])

  return <>{children}</>
}
