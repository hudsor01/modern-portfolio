import type { Metadata } from 'next'
import { NotFoundShell } from '@/components/error/not-found-shell'

// Segment-level not-found for /projects/[slug]. Rendered when getProject
// returns null and the page calls notFound(). HTTP 404 status comes from
// the notFound() call in the page; this template just supplies the body.
// Metadata export prevents the layout default title from leaking into
// 404 responses.
export const metadata: Metadata = {
  title: '404 — Project not found',
  robots: { index: false, follow: false },
}

export default function ProjectNotFound() {
  return (
    <NotFoundShell
      heading="Project not found"
      message="The project you're looking for doesn't exist or may have been moved."
      href="/projects"
      linkLabel="← Browse all projects"
      kind="project"
    />
  )
}
