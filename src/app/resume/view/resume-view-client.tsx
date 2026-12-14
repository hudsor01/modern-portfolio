'use client'

import { SECTION_RHYTHM } from '@/lib/section-rhythm'
import { cn } from '@/lib/utils'
import { RESUME_PDF_DOWNLOAD_NAME, RESUME_PDF_PATH } from '@/lib/resume-pdf'
import React from 'react'
import { Navbar } from '@/components/layout/navbar'
import { Download, FileText, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { DecorativeBlob } from '@/components/ui/decorative-blob'
import Link from 'next/link'
import { CONTACT } from '@/lib/contact-info'
import { PdfViewer } from '../_components/pdf-viewer'
import { headline } from '../data/constants'

const ResumeViewClient = React.memo(function ResumeViewClient() {
  const handleDownload = () => {
    const link = document.createElement('a')
    link.href = RESUME_PDF_PATH
    link.download = RESUME_PDF_DOWNLOAD_NAME
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main id="main-content" tabIndex={-1} className="relative overflow-x-clip">
        {/* Decorative background elements */}
        <DecorativeBlob position="top-right" />
        <DecorativeBlob position="bottom-left" />

        <div
          className={cn('relative max-w-7xl mx-auto px-6 lg:px-8', SECTION_RHYTHM.top)}
          data-rhythm="top"
        >
          {/* Header */}
          <div className="mb-12 text-center">
            <h1 className="mb-4">Richard Hudson - Resume</h1>
            <p className="mb-8">
              {headline} | {CONTACT.location.display}
            </p>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-4 justify-center">
              <Button
                data-track="Resume Download"
                data-track-location="resume-view"
                data-track-target={RESUME_PDF_PATH}
                onClick={handleDownload}
                size="lg"
                className="px-8 text-base font-medium"
              >
                <Download className="mr-2 h-5 w-5" />
                Download PDF
              </Button>

              <Button variant="outline" size="lg" asChild className="px-8 text-base font-semibold">
                <Link href="/resume" prefetch={false} className="flex items-center">
                  <FileText className="mr-2 h-5 w-5" />
                  View Web Version
                </Link>
              </Button>

              <Button variant="outline" size="lg" asChild className="px-8 text-base font-semibold">
                <a
                  data-track="Resume Open"
                  data-track-location="resume-view"
                  href={RESUME_PDF_PATH}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center"
                >
                  <ExternalLink className="mr-2 h-5 w-5" />
                  Open in New Tab
                </a>
              </Button>
            </div>
          </div>

          {/* PDF Viewer */}
          <div className="max-w-5xl mx-auto">
            <Card padding="none" className="overflow-hidden">
              <PdfViewer location="resume-view" />
            </Card>
          </div>
        </div>
      </main>
    </div>
  )
})

export default ResumeViewClient
