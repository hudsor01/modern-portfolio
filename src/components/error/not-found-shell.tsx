import { NotFoundEvent, type NotFoundKind } from '@/components/analytics/not-found-event'
import { LINK_HIT_AREA } from '@/components/ui/control'
import { Navbar } from '@/components/layout/navbar'
import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { cn } from '@/lib/utils'
import Link from 'next/link'

// The one 404 frame (Navbar + 404 body + analytics event) behind the root and
// the three segment-level not-found.tsx templates. The HTTP 404 status comes
// from the notFound() call in the page or layout, never from this shell or a
// not-found.tsx: calling notFound() there is recursive, and Vercel then serves
// the 404 body with HTTP 200 (a Google "Soft 404").
export function NotFoundShell({
  heading,
  message,
  href,
  linkLabel,
  kind,
}: {
  heading: string
  message: string
  href: string
  linkLabel: string
  kind: NotFoundKind
}) {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main
        id="main-content"
        tabIndex={-1}
        className={cn('min-h-[70vh] grid place-items-center px-6', SECTION_RHYTHM.top)}
        data-rhythm="top"
      >
        <div className="text-center max-w-md">
          <p aria-hidden="true" className="uppercase tracking-wide">
            404
          </p>
          <h1 className="mt-2 mb-4">{heading}</h1>
          <p className="mb-6">{message}</p>
          <Link
            data-track="CTA Click"
            data-track-location="not-found"
            href={href}
            className={cn('text-primary hover:underline', LINK_HIT_AREA)}
          >
            {linkLabel}
          </Link>
        </div>
        <NotFoundEvent kind={kind} />
      </main>
    </div>
  )
}
