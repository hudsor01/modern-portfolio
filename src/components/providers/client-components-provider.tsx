'use client'

import type React from 'react'
import { ChunkRecoveryProvider } from './chunk-recovery-provider'

/**
 * Client Components Provider
 * Mounts client-only providers for the root layout, currently chunk-failure
 * recovery (MON-03).
 */
export function ClientComponentsProvider({ children }: { children: React.ReactNode }) {
  return <ChunkRecoveryProvider>{children}</ChunkRecoveryProvider>
}
