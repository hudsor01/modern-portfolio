'use client'

import { useEffect, useState } from 'react'

/**
 * False for the server render and the first client render, true once the component has
 * mounted. A chart that must not draw before mount renders `ChartMountSpinner` until then.
 */
export function useMounted(): boolean {
  const [isMounted, setIsMounted] = useState(false)

  useEffect(() => {
    setIsMounted(true)
  }, [])

  return isMounted
}

/** The spinner a chart shows in its box until it has mounted (see `useMounted`). */
export function ChartMountSpinner() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="relative">
        <div className="w-12 h-12 border-4 border-primary/20 rounded-full" />
        <div className="absolute top-0 left-0 w-12 h-12 border-4 border-primary rounded-full animate-spin border-t-transparent" />
      </div>
    </div>
  )
}
