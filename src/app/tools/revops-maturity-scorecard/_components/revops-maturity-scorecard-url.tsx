'use client'

import { useCallback, useRef } from 'react'
import { useQueryState } from 'nuqs'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import { answersUrlParser, TOOL_URL_STATE_REASON } from '@/lib/tool-url-state'
import { RevOpsMaturityScorecard } from './revops-maturity-scorecard'

const ANSWERS_PARAM = 'a'

/**
 * The only reader of the scorecard's `a` param. The page is force-static, so its prerender
 * cannot see the query: the fallback is the empty scorecard with no Copy link. Answers are
 * written as given (partial progress survives a reload, D-11); a param that is not a full
 * 16-character code reads as no answers and is dropped from the URL. Canonical stays bare.
 */
function ScorecardFromUrl() {
  const [answers, setAnswers] = useQueryState(
    ANSWERS_PARAM,
    answersUrlParser.withOptions({ history: 'replace' })
  )
  const written = useRef<string | null>(null)

  const onAnswersChange = useCallback(
    (next: Record<string, number>) => {
      const code = answersUrlParser.serialize(next)
      if (code === written.current) return
      written.current = code
      void setAnswers(Object.keys(next).length > 0 ? next : null)
    },
    [setAnswers]
  )

  return (
    <RevOpsMaturityScorecard initialAnswers={answers} onAnswersChange={onAnswersChange} shareable />
  )
}

export function RevOpsMaturityScorecardUrl() {
  return (
    <TabStateBoundary fallback={<RevOpsMaturityScorecard />} reason={TOOL_URL_STATE_REASON}>
      <ScorecardFromUrl />
    </TabStateBoundary>
  )
}
