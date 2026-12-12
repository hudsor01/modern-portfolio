'use client'

import { Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-sonner-toast'

const COPY_FAILED = "Couldn't copy the link. Copy it from the address bar instead."

/**
 * Shared by both tools. `getUrl` builds the link from the tool's current state at click
 * time (never `location.href`, which lags nuqs' throttled URL write). The Sonner toast is the only announcement (no live region here), and
 * the label never changes. Rendered only when there is something to share: callers decide.
 */
export function CopyLinkButton({ getUrl }: { getUrl: () => string }) {
  const { success, error } = useToast()

  async function copy() {
    const clipboard =
      typeof navigator.clipboard?.writeText === 'function' ? navigator.clipboard : null
    if (clipboard === null) {
      error(COPY_FAILED)
      return
    }
    try {
      await clipboard.writeText(getUrl())
      success('Link copied')
    } catch {
      error(COPY_FAILED)
    }
  }

  return (
    <div className="mt-6">
      <Button type="button" variant="outline" size="lg" data-track="Copy tool link" onClick={copy}>
        <Link2 aria-hidden="true" />
        Copy link
      </Button>
    </div>
  )
}
