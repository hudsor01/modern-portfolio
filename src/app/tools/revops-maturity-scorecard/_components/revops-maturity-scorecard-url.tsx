'use client'

import { useCallback, useRef } from 'react'
import { useQueryState } from 'nuqs'
import { TabStateBoundary } from '@/components/projects/tab-state-boundary'
import {
  ANSWERS_PARAM,
  answersShareUrl,
  answersUrlParser,
  TOOL_URL_STATE_REASON,
} from '@/lib/tool-url-state'
import { RevOpsMaturityScorecard } from './revops-maturity-scorecard'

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
  const latest = useRef(answers)

  const onAnswersChange = useCallback(
    (next: Record<string, number>) => {
      latest.current = next
      const code = answersUrlParser.serialize(next)
      if (code === written.current) return
      written.current = code
      void setAnswers(Object.keys(next).length > 0 ? next : null)
    },
    [setAnswers]
  )

  // Built from the answers just reported (see the calculator wrapper).
  const shareUrl = useCallback(
    () =>
      answersShareUrl(window.location.href, {
        [ANSWERS_PARAM]: Object.keys(latest.current).length > 0 ? latest.current : null,
      }),
    []
  )

  return (
    <RevOpsMaturityScorecard
      initialAnswers={answers}
      onAnswersChange={onAnswersChange}
      shareUrl={shareUrl}
    />
  )
}

export function RevOpsMaturityScorecardUrl() {
  return (
    <TabStateBoundary fallback={<RevOpsMaturityScorecard />} reason={TOOL_URL_STATE_REASON}>
      <ScorecardFromUrl />
    </TabStateBoundary>
  )
}
