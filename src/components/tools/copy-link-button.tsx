'use client'

import { Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-sonner-toast'

const COPY_FAILED = "Couldn't copy the link. Copy it from the address bar instead."

/**
 * Shared by both tools. Reads the URL at click time, after nuqs has replaced it with the
 * current inputs. The Sonner toast is the only announcement (no live region here), and
 * the label never changes. Rendered only when there is something to share: callers decide.
 */
export function CopyLinkButton() {
  const { success, error } = useToast()

  async function copy() {
    const clipboard =
      typeof navigator.clipboard?.writeText === 'function' ? navigator.clipboard : null
    if (clipboard === null) {
      error(COPY_FAILED)
      return
    }
    try {
      await clipboard.writeText(window.location.href)
      success('Link copied')
    } catch {
      error(COPY_FAILED)
    }
  }

  return (
    <div className="mt-6">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-(--hit-target)"
        data-track="Copy tool link"
        onClick={copy}
      >
        <Link2 aria-hidden="true" />
        Copy link
      </Button>
    </div>
  )
}
