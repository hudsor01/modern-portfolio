'use client'

import { CONTROL_HOVER, controlVariants } from '@/components/ui/control'
import { RESUME_PDF_DOWNLOAD_NAME } from '@/lib/resume-pdf'
import { cn } from '@/lib/utils'
import { useState, useEffect } from 'react'

interface ResumeViewerProps {
  pdfUrl: string
}

export function ResumeViewer({ pdfUrl }: ResumeViewerProps) {
  const [height, setHeight] = useState('800px')
  const [loadError, setLoadError] = useState(false)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    // Update height based on viewport
    const updateHeight = () => {
      const windowHeight = window.innerHeight
      setHeight(`${windowHeight * 0.85}px`)
    }

    updateHeight()
    window.addEventListener('resize', updateHeight)

    return () => window.removeEventListener('resize', updateHeight)
  }, [])

  // Handle object load
  const handleLoad = () => {
    setIsLoading(false)
  }

  // Handle object error
  const handleError = () => {
    setLoadError(true)
    setIsLoading(false)
  }

  // If PDF fails to load, show fallback
  if (loadError) {
    return (
      <div className="w-full p-12 text-center space-y-6">
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="w-16 h-16 mx-auto bg-primary/10 rounded-full flex items-center justify-center">
            <svg
              className="w-8 h-8 text-primary"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
          </div>
          <h3>PDF Viewer Unavailable</h3>
          <p>
            Your browser doesn't support inline PDF viewing. Please use one of the options below:
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center pt-4">
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                controlVariants({ size: 'lg' }),
                'inline-flex items-center justify-center gap-2 px-6 bg-primary text-primary-foreground transition-colors',
                CONTROL_HOVER.primary
              )}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                />
              </svg>
              Open in New Tab
            </a>
            <a
              href={pdfUrl}
              download={RESUME_PDF_DOWNLOAD_NAME}
              className={cn(
                controlVariants({ size: 'lg' }),
                'inline-flex items-center justify-center gap-2 px-6 bg-secondary/10 text-foreground border border-border transition-colors',
                CONTROL_HOVER.secondaryTint
              )}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
              Download PDF
            </a>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full relative">
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-card z-10">
          <div className="text-center space-y-4">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto" />
            <p>Loading PDF...</p>
          </div>
        </div>
      )}
      <object
        data={pdfUrl}
        type="application/pdf"
        style={{ height }}
        width="100%"
        aria-label="Richard Hudson Resume"
        className="border border-border rounded-lg block"
        onLoad={handleLoad}
        onError={handleError}
      >
        <p className="text-center p-8">
          Your browser doesn't support PDF viewing.{' '}
          <a
            href={pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={cn('text-primary underline ml-2', CONTROL_HOVER.primaryText)}
          >
            Open PDF in new tab
          </a>
        </p>
      </object>
    </div>
  )
}
