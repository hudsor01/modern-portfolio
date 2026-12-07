'use client'

import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { cn } from '@/lib/utils'
import { RESUME_PDF_DOWNLOAD_NAME, RESUME_PDF_PATH } from '@/lib/resume-pdf'
import { useEffect, useState } from 'react'

import { useToast } from '@/hooks/use-sonner-toast'
import { Navbar } from '@/components/layout/navbar'
import { Card } from '@/components/ui/card'
import { PdfViewer } from './pdf-viewer'
import { createContextLogger } from '@/lib/logger'
import { HeroHeader, RESUME_PDF_PREVIEW_ID } from './HeroHeader'
import { AboutSection } from './AboutSection'
import { ExperienceSection } from './ExperienceSection'
import { EducationCertifications } from './EducationCertifications'
import { SkillsSection } from './SkillsSection'
import { DecorativeBlob } from '@/components/ui/decorative-blob'
import { preloadPrintFonts } from '@/lib/print-fonts'

const logger = createContextLogger('ResumePage')

export default function ResumePageContent() {
  const { loading: showLoadingToast, success: showSuccessToast, error: showErrorToast } = useToast()
  const [showPdf, setShowPdf] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)

  // Warm the static print faces (print-fonts.css) after load so the first
  // print already uses them; nothing on screen renders with them.
  useEffect(() => {
    preloadPrintFonts()
  }, [])

  const handleDownloadResume = async () => {
    setIsDownloading(true)
    const toastId = showLoadingToast('Preparing your resume...', { duration: 3000 })

    try {
      const a = document.createElement('a')
      a.href = RESUME_PDF_PATH
      a.download = RESUME_PDF_DOWNLOAD_NAME
      document.body.appendChild(a)
      a.click()
      a.remove()

      showSuccessToast('Resume downloaded successfully!', { id: toastId })
    } catch (error) {
      logger.error('Download error', error instanceof Error ? error : new Error(String(error)))
      showErrorToast('Failed to download resume. Please try again.', { id: toastId })
    } finally {
      setIsDownloading(false)
    }
  }

  const handleToggleView = () => {
    setShowPdf(!showPdf)
  }

  return (
    <>
      <Navbar />
      <main
        id="main-content"
        tabIndex={-1}
        // Scopes the print-font override in print-fonts.css to this page.
        data-resume-print
        className="relative min-h-screen bg-background overflow-x-clip print:min-h-0 print:bg-transparent"
      >
        {/* Decorative background elements */}
        <DecorativeBlob position="top-right" />
        <DecorativeBlob position="bottom-left" />

        <div
          className={cn(
            SECTION_RHYTHM.top,
            'relative max-w-7xl mx-auto px-6 lg:px-8 space-y-16 print:max-w-none print:p-0 print:space-y-5'
          )}
          data-rhythm="top"
        >
          {/* Hero Header */}
          <div>
            <HeroHeader
              showPdf={showPdf}
              isDownloading={isDownloading}
              onDownloadResume={handleDownloadResume}
              onToggleView={handleToggleView}
            />
          </div>

          <div>
            {/* Resume content. Always rendered so printing with the preview open
                still prints the résumé: the preview hides it on screen only. */}
            <div className={`space-y-16 print:space-y-5${showPdf ? ' hidden print:block' : ''}`}>
              <AboutSection />
              <ExperienceSection />
              <EducationCertifications />
              <SkillsSection />
            </div>

            {/* Always present so the toggle's aria-controls resolves; empty while closed. */}
            <div id={RESUME_PDF_PREVIEW_ID} className="empty:hidden">
              {showPdf && (
                // PDF viewer: screen only, an embedded PDF prints blank or clipped
                <Card
                  data-resume-preview
                  padding="none"
                  className="overflow-hidden animate-fade-in-up print:hidden"
                >
                  <PdfViewer location="resume-preview" />
                </Card>
              )}
            </div>
          </div>
        </div>
      </main>
    </>
  )
}
