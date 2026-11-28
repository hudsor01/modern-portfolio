import { cva, type VariantProps } from 'class-variance-authority'

/**
 * The one height/radius map shared by Button, Input, SelectTrigger, textarea
 * (radius only), calculator inputs, Send, pills and every CTA.
 *
 * It carries height and radius only. Padding, font size and weight stay per
 * component, so moving a raw CTA onto it never changes its weight. Do not route
 * anchors through `buttonVariants`: its `[a&]:font-normal` beats `font-semibold`.
 *
 * `fit: 'min'` is for CTAs whose label may wrap at 390px.
 * `shape: 'pill'` is the full radius (D-02).
 *
 * Pixel table at the 14px root; globals.css `@theme` must hold exactly these
 * (pinned by src/lib/__tests__/scales.test.ts).
 */
export const CONTROL_PX = { sm: 32, md: 40, lg: 48 } as const
export const RADIUS_PX = { control: 7, card: 14 } as const

export const controlVariants = cva('', {
  variants: {
    size: { sm: '', md: '', lg: '' },
    shape: { control: 'rounded-control', pill: 'rounded-full' },
    fit: { fixed: '', min: '' },
  },
  compoundVariants: [
    { size: 'sm', fit: 'fixed', class: 'h-control-sm' },
    { size: 'md', fit: 'fixed', class: 'h-control-md' },
    { size: 'lg', fit: 'fixed', class: 'h-control-lg' },
    { size: 'sm', fit: 'min', class: 'min-h-control-sm' },
    { size: 'md', fit: 'min', class: 'min-h-control-md' },
    { size: 'lg', fit: 'min', class: 'min-h-control-lg' },
  ],
  defaultVariants: { size: 'md', shape: 'control', fit: 'fixed' },
})

export type ControlProps = VariantProps<typeof controlVariants>

/**
 * The one field role: resting border-input (3.49:1, WCAG 1.4.11, guarded by
 * field-boundary-tokens.test.ts), hover darkens to primary when enabled and
 * valid, focus-visible shows border-ring beside the global outline, and
 * aria-invalid stays destructive. Used by Input, SelectTrigger, the contact
 * textarea, the blog search and the calculator inputs (D-H1, D-H2).
 */
export const FIELD_STATE =
  'border-input enabled:not-aria-invalid:hover:border-primary not-aria-invalid:focus-visible:border-ring aria-invalid:border-destructive'

/**
 * The same 2px solid ring outline at a 2px offset, drawn on a label whose
 * sr-only radio has focus-visible; outline (not ring) so forced-colors keeps
 * it (D-F3).
 */
export const FOCUS_PROXY =
  'has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-ring has-focus-visible:outline-offset-2'
