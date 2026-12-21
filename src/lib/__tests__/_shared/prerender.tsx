import type { ReactElement } from 'react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { prerender } from 'react-dom/static'

/** Prerenders `ui` as the static build would (no query visible) inside a nuqs adapter holding `query`. */
export async function prerenderWithQuery(
  query: string,
  ui: ReactElement
): Promise<{ html: string; errors: unknown[] }> {
  const errors: unknown[] = []
  const { prelude } = await prerender(
    <NuqsTestingAdapter searchParams={query}>{ui}</NuqsTestingAdapter>,
    { onError: (e) => void errors.push(e) }
  )
  return { html: await new Response(prelude).text(), errors }
}
