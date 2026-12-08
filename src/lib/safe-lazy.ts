'use client'

import type { ComponentType } from 'react'
import { isChunkLoadError, isModuleFactoryMissing } from '@/lib/chunk-errors'
import { captureChunkRecovery, reportChunkFailure } from '@/lib/chunk-recovery'

type LazyImport<T> = Promise<{ default: ComponentType<T> }>

const LAZY_RETRY_DELAY_MS = 1000

/**
 * Wraps a `next/dynamic` import so a failed chunk load is retried once and a
 * persistent one is handed to page recovery.
 *
 * Turbopack retries a failed chunk script once itself and forgets the failed
 * entry, so a second import about a second later re-fetches. The retry runs
 * inside the loader promise because next/dynamic caches the resolved module for
 * the page lifetime (the skeleton stays up meanwhile). A module-factory error is
 * deterministic skew, so it skips the wait and goes straight to page recovery.
 * Non-chunk failures render the fallback without reloading.
 */
export function safeLazy<T>(
  importFn: () => LazyImport<T>,
  label: string,
  Fallback: ComponentType<T>
): () => LazyImport<T> {
  return async () => {
    try {
      return await importFn()
    } catch (firstError: unknown) {
      let error = firstError
      if (!isModuleFactoryMissing(error)) {
        captureChunkRecovery('retry', { error, source: 'lazy', label })
        await new Promise<void>((resolve) =>
          setTimeout(resolve, LAZY_RETRY_DELAY_MS + Math.floor(Math.random() * 250))
        )
        try {
          return await importFn()
        } catch (retryError: unknown) {
          error = retryError
        }
      }
      captureChunkRecovery('exhausted', { error, source: 'lazy', label })
      if (isChunkLoadError(error)) reportChunkFailure(error, 'lazy', label)
      return { default: Fallback }
    }
  }
}
