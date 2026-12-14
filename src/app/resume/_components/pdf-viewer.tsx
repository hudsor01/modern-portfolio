'use client'

import { CONTROL_HOVER, controlVariants } from '@/components/ui/control'
import { RESUME_PDF_DOWNLOAD_NAME, RESUME_PDF_PATH } from '@/lib/resume-pdf'
import { cn } from '@/lib/utils'
import { Download, ExternalLink, FileText } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

type PdfLocation = 'resume-view' | 'resume-preview'
type PdfPhase = 'loading' | 'ready' | 'error' | 'mobile'

// Playwright's chromium and webkit never fire load or error on a PDF <object>,
// so the overlay must clear on its own; the object itself is never hidden.
const PDF_LOAD_TIMEOUT_MS = 4000

function PdfFallbackPanel({
  heading,
  body,
  trackLocation,
  location,
}: {
  heading: string
  body: string
  trackLocation: string
  location: PdfLocation
}) {
  const isView = location === 'resume-view'
  return (
    // p-6 below sm: at 320px with a 17px classic scrollbar, p-12 leaves ~175px for the
    // "Open in New Tab" lg button (~182px) and clips it. py-12 is banned by the section-rhythm guard.
    <div className={cn('w-full p-6 sm:p-12 text-center', isView && 'flex min-h-96 items-center')}>
      <div className="w-full max-w-2xl mx-auto space-y-4">
        <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
          <FileText className="h-8 w-8 text-primary" aria-hidden="true" />
        </div>
        <h2 className="look-h3">{heading}</h2>
        <p>{body}</p>
        <div className="flex flex-col sm:flex-row gap-4 justify-center pt-4">
          <a
            href={RESUME_PDF_PATH}
            target="_blank"
            rel="noopener noreferrer"
            data-track="Resume Open"
            data-track-location={trackLocation}
            data-track-target={RESUME_PDF_PATH}
            className={cn(
              controlVariants({ size: 'lg' }),
              'inline-flex items-center justify-center gap-2 px-6 bg-primary text-primary-foreground',
              CONTROL_HOVER.primary
            )}
          >
            <ExternalLink className="h-5 w-5" aria-hidden="true" />
            Open in New Tab
          </a>
          <a
            href={RESUME_PDF_PATH}
            download={RESUME_PDF_DOWNLOAD_NAME}
            data-track="Resume Download"
            data-track-location={trackLocation}
            data-track-target={RESUME_PDF_PATH}
            className={cn(
              controlVariants({ size: 'lg' }),
              'inline-flex items-center justify-center gap-2 px-6 bg-secondary/10 text-foreground border border-border',
              CONTROL_HOVER.secondaryTint
            )}
          >
            <Download className="h-5 w-5" aria-hidden="true" />
            Download PDF
          </a>
        </div>
      </div>
    </div>
  )
}

export function PdfViewer({ location }: { location: PdfLocation }) {
  const [phase, setPhase] = useState<PdfPhase>('loading')
  const objectRef = useRef<HTMLObjectElement>(null)
  const isView = location === 'resume-view'

  useEffect(() => {
    // Below md or a coarse pointer. Two literal queries: the css-units guard allows
    // only min-width Tailwind breakpoints and feature queries in matchMedia calls.
    if (
      typeof window.matchMedia === 'function' &&
      (!window.matchMedia('(min-width: 48rem)').matches ||
        window.matchMedia('(pointer: coarse)').matches)
    ) {
      setPhase('mobile')
      return
    }
    // React attaches no `error` listener to <object> (only `load`), so onError would
    // never fire: listen natively.
    const object = objectRef.current
    const onError = () => setPhase('error')
    object?.addEventListener('error', onError)
    // A load that fired before hydration left a document behind.
    if (object?.contentDocument) {
      setPhase((p) => (p === 'loading' ? 'ready' : p))
    }
    const timer = setTimeout(
      () => setPhase((p) => (p === 'loading' ? 'ready' : p)),
      PDF_LOAD_TIMEOUT_MS
    )
    return () => {
      clearTimeout(timer)
      object?.removeEventListener('error', onError)
    }
  }, [])

  if (phase === 'mobile') {
    return (
      <PdfFallbackPanel
        heading="View the résumé PDF"
        body="Inline PDF preview isn't supported on most phones. Open it in a new tab or download a copy."
        trackLocation="resume-mobile-fallback"
        location={location}
      />
    )
  }

  if (phase === 'error') {
    return (
      <PdfFallbackPanel
        heading="PDF preview unavailable"
        body="Your browser couldn't display the résumé here. Open it in a new tab or download it instead."
        trackLocation={`${location}-fallback`}
        location={location}
      />
    )
  }

  return (
    <div className="w-full relative" aria-busy={phase === 'loading'}>
      {phase === 'loading' && (
        <div
          data-pdf-overlay
          role="status"
          className="absolute inset-0 z-10 flex items-center justify-center bg-card"
        >
          <div className="text-center space-y-4">
            <div
              aria-hidden="true"
              className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"
            />
            <p>Loading PDF…</p>
          </div>
        </div>
      )}
      <noscript>
        <style>{'[data-pdf-overlay]{display:none}'}</style>
      </noscript>
      <object
        ref={objectRef}
        data={RESUME_PDF_PATH}
        type="application/pdf"
        aria-label="Richard Hudson Resume"
        className={cn('block w-full bg-white', isView ? 'h-[800px]' : 'h-[85vh]')}
        onLoad={() => setPhase((p) => (p === 'loading' ? 'ready' : p))}
      >
        <p className="text-center p-8">
          Your browser can't display PDFs inline.{' '}
          <a href={RESUME_PDF_PATH} target="_blank" rel="noopener noreferrer" className="text-link">
            Open PDF in new tab
          </a>
        </p>
      </object>
    </div>
  )
}
