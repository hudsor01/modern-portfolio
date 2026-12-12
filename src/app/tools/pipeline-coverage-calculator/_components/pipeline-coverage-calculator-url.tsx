'use client'

import { useCallback, useRef } from 'react'
import { useQueryStates } from 'nuqs'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import {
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

  // The first report always writes, which normalises a hand-edited or invalid URL; later
  // ones write only when the valid record changed. Invalid fields drop their param.
  const onShareChange = useCallback(
    (values: CalculatorInputs) => {
      const record = calculatorUrlRecord(values)
      const key = JSON.stringify(record)
      if (key === written.current) return
      written.current = key
      void setUrl(record)
    },
    [setUrl]
  )

  return <PipelineCoverageCalculator initial={url} onShareChange={onShareChange} shareable />
}

export function PipelineCoverageCalculatorUrl() {
  return (
    <TabStateBoundary fallback={<PipelineCoverageCalculator />} reason={TOOL_URL_STATE_REASON}>
      <CalculatorFromUrl />
    </TabStateBoundary>
  )
}
