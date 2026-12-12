'use client'

import { useCallback, useRef } from 'react'
import { useQueryStates } from 'nuqs'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import {
  calculatorShareUrl,
  calculatorUrlParsers,
  calculatorUrlRecord,
  TOOL_URL_STATE_REASON,
} from '@/lib/tool-url-state'
import type { CalculatorInputs } from '@/lib/pipeline-coverage'
import { PipelineCoverageCalculator } from './pipeline-coverage-calculator'

/**
 * The only reader of the calculator's query. The page is force-static, so its prerender
 * cannot see the query: the boundary's fallback is the calculator at its defaults with no
 * Copy link, and the live tree takes over in the browser seeded from the validated params.
 * The canonical stays the bare tool path.
 */
function CalculatorFromUrl() {
  const [url, setUrl] = useQueryStates(calculatorUrlParsers, { history: 'replace' })
  const written = useRef<string | null>(null)
  const latest = useRef(calculatorUrlRecord(url))

  // The first report always writes, which normalises a hand-edited or invalid URL; later
  // ones write only when the valid record changed. Invalid fields drop their param.
  const onShareChange = useCallback(
    (values: CalculatorInputs) => {
      const record = calculatorUrlRecord(values)
      latest.current = record
      const key = JSON.stringify(record)
      if (key === written.current) return
      written.current = key
      void setUrl(record)
    },
    [setUrl]
  )

  // Built from the record just reported, so a click right after an edit copies the new
  // inputs even before nuqs has flushed them to the address bar.
  const shareUrl = useCallback(() => calculatorShareUrl(window.location.href, latest.current), [])

  return (
    <PipelineCoverageCalculator initial={url} onShareChange={onShareChange} shareUrl={shareUrl} />
  )
}

export function PipelineCoverageCalculatorUrl() {
  return (
    <TabStateBoundary fallback={<PipelineCoverageCalculator />} reason={TOOL_URL_STATE_REASON}>
      <CalculatorFromUrl />
    </TabStateBoundary>
  )
}
