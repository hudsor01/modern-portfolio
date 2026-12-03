import type { Metadata } from 'next'
import { NotFoundShell } from '@/components/error/not-found-shell'

// Override the root layout's homepage default title so 404 pages render
// "404 — Page Not Found" instead of "Richard Hudson | Revenue Operations
// Professional" (browser audit finding). robots.noindex prevents Google
// from indexing the 404 body — segment-level not-found.tsx files already
// set this; the global template did not.
export const metadata: Metadata = {
  title: '404 — Page Not Found',
  robots: { index: false, follow: false },
}

// Rendered (with HTTP 404) whenever any page or layout calls `notFound()`
// from next/navigation. The previous version called notFound() from inside
// itself, which is recursive and caused Vercel to serve the rendered HTML
// with HTTP 200 instead of 404 — Google's "Soft 404" bucket flagged dead
// /blog/[slug] URLs because of that. It renders the same NotFoundShell
// (Navbar + 404 body) as the segment-level not-found.tsx files, so a global
// 404 (e.g. /totally-fake-url) is visually consistent with /blog/<bad>,
// /projects/<bad>, /blog/category/<bad>.
export default function NotFound() {
  return (
    <NotFoundShell
      heading="Page not found"
      message="The page you're looking for doesn't exist or has been moved."
      href="/"
      linkLabel="← Back to home"
      kind="page"
    />
  )
}
