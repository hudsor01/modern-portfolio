import type { ReactNode } from 'react'

// Frame only: the page passes its own static <li><Link data-track=…> elements as
// `children`, so each link, its tracking and its copy stay in the page file. A
// mapped link array would add React keys to the RSC payload.
export function ToolRelatedReading({
  heading,
  children,
}: {
  heading: string
  children: ReactNode
}) {
  return (
    <section className="mt-12 pt-8 border-t border-border max-w-3xl">
      <h2 className="mb-4">{heading}</h2>
      <ul className="space-y-2 text-primary">{children}</ul>
    </section>
  )
}
