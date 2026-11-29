'use client'

import { parseAsStringLiteral, useQueryState } from 'nuqs'

/**
 * Shared tab state for project pages. Owns the nuqs `?tab=` query param plus the
 * lowercase-key ⇄ Title-Case-label round-trip that every *PageContent component
 * was duplicating, including hyphenated keys (e.g. 'top-performers' ⇄
 * 'Top performers'). Returns props ready to spread onto ProjectPageLayout.
 *
 *   const { activeTab, timeframes, activeTimeframe, onTimeframeChange } =
 *     useTabQueryState(tabs)
 *
 * Pass `tabs` as a const tuple so `activeTab` stays narrowed to that page's
 * Tab union.
 *
 * The pages are prerendered with `force-static`, where the query reads as empty, so
 * `activeTab` is only right in the browser: render anything that depends on it
 * inside a TabStateBoundary whose fallback is the first (default) tab
 * (ProjectPageLayout already does for the tab buttons).
 */
function toLabel(tab: string): string {
  const spaced = tab.replace(/-/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function toTab(label: string): string {
  return label.toLowerCase().replace(/ /g, '-')
}

export function useTabQueryState<const Tabs extends readonly string[]>(tabs: Tabs) {
  type Tab = Tabs[number]
  // A ?tab= that is not one of `tabs` (e.g. ?tab=foo) parses to the default, so the
  // page shows its first tab with that pill pressed instead of an empty tab region.
  const [activeTab, setActiveTab] = useQueryState(
    'tab',
    parseAsStringLiteral<Tab>(tabs).withDefault(tabs[0] as Tab)
  )

  return {
    activeTab,
    setActiveTab,
    timeframes: tabs.map(toLabel),
    activeTimeframe: toLabel(activeTab),
    onTimeframeChange: (timeframe: string) => setActiveTab(toTab(timeframe) as Tab),
  }
}
