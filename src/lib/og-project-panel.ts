import 'server-only'
import { fitFontSize, type loadOgMetrics } from '@/lib/og-text-fit'
import { type ProjectPreviewModel, previewRowValue } from '@/lib/project-preview'

// Results panel of the /api/og project card (border-box): the text column is what is left
// of the width after padding and border, and a bar at 100% fills it exactly.
export const PANEL_WIDTH_PX = 440
export const PANEL_PADDING_PX = 32
export const PANEL_BORDER_PX = 1
export const PANEL_TEXT_WIDTH_PX = PANEL_WIDTH_PX - 2 * PANEL_PADDING_PX - 2 * PANEL_BORDER_PX

/** Spec size of a row's value line, and the floor it may shrink to. */
export const PANEL_VALUE_MAX_PX = 28
// 20px is the size of the metric label above each value (and of every other card caption):
// below it a figure would read smaller than its own label.
export const PANEL_VALUE_MIN_PX = 20

/** Every value line of a model, as drawn (the arrow is set in Geist: Spline Sans has no glyph for it). */
export function panelValueTexts(model: ProjectPreviewModel): string[] {
  return model.kind === 'rows' ? model.rows.map(previewRowValue) : []
}

/**
 * One font size for all value lines of a card, so rows stay visually consistent: the
 * largest size up to the spec size at which every line sets on one line of the panel.
 */
export function panelValueSize(
  model: ProjectPreviewModel,
  metrics: Awaited<ReturnType<typeof loadOgMetrics>>
): number {
  return fitFontSize(panelValueTexts(model), {
    metrics: metrics.sans,
    maxSize: PANEL_VALUE_MAX_PX,
    minSize: PANEL_VALUE_MIN_PX,
    width: PANEL_TEXT_WIDTH_PX,
  })
}
