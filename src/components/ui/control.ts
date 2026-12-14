import { cva } from 'class-variance-authority'

/**
 * The one height/radius map shared by Button, Input, SelectTrigger, textarea
 * (radius only), calculator inputs, Send, pills and every CTA.
 *
 * It carries height and radius only. Padding, font size and weight stay per
 * component, so moving a raw CTA onto it never changes its weight. Button no
 * longer overrides anchor weight (Phase 25, D-C1), so weight comes from the
 * caller's class or Button's `font-medium`.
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

/**
 * The one hit-area string for standalone text links (HDR-03, D-08..D-10). Vertical
 * padding of (44px - 1lh) / 2 grows the box to 44px for a one-line link, and the
 * equal negative margin keeps the layout box at the text's own height, so nothing
 * moves and the global focus outline follows the 44px box. Padding, not min-height,
 * so a link that wraps keeps a layout box equal to its content. Classes only: hover
 * and colour stay in their CONTROL_HOVER roles. Never `-my-[...]` (inverts the sign)
 * and never `min-h-11` (the root is 14px). Neighbours need at least (44px - 1lh) of
 * gap between their line boxes (23px at a 21px line height) or real spacing (D-11).
 * The constant owns the link's display, padding and margin: never compose a spacing,
 * height or display utility beside it (put spacing on a wrapper); hover-roles.test.ts
 * fails on one.
 */
export const LINK_HIT_AREA =
  'inline-flex items-center py-[calc((var(--hit-target)-1lh)/2)] my-[calc((1lh-var(--hit-target))/2)]'

/**
 * LINK_HIT_AREA behind `max-md:`, for links that must keep their desktop box exactly (the
 * footer, owner 2026-12-14, D-01): the same 44px hit box below md, nothing from md up. Below
 * md neighbours need at least 44px - 1lh between their line boxes (26.5px at text-sm), so the
 * footer lists use `max-md:space-y-8`. WORDMARK_HIT_AREA_PHONE is for a link that is the only
 * inline content of its block (the footer wordmark): a `flex w-fit` box instead of
 * `inline-flex`, so it is not placed on a strut-sized line box. Never compose a spacing,
 * height or display utility beside either (hover-roles.test.ts fails on one); LINK_HIT_AREA
 * itself is unchanged.
 */
export const LINK_HIT_AREA_PHONE =
  'max-md:inline-flex max-md:items-center max-md:py-[calc((var(--hit-target)-1lh)/2)] max-md:my-[calc((1lh-var(--hit-target))/2)]'

export const WORDMARK_HIT_AREA_PHONE =
  'max-md:flex max-md:w-fit max-md:py-[calc((var(--hit-target)-1lh)/2)] max-md:my-[calc((1lh-var(--hit-target))/2)]'

/**
 * The one hover string per role (D-H1). Every literal sits here verbatim so the
 * Tailwind scanner emits it; consumers compose with `cn(...)`. Hover utilities are
 * wrapped in `@media (hover: hover)` by Tailwind, so touch devices never stick.
 * Every role is hover-only except `expanded`, which also carries its open (rest)
 * state: `aria-expanded:` fill, border and text apply without hover (D-07).
 *
 * - primary: primary fills (Button default, both navbar Let's Talk CTAs, tool-card
 *   CTA, case-study CTA, contact Send, résumé Open PDF, scroll-to-top); no shadow change
 * - secondary: secondary fills (Button secondary)
 * - secondaryTint: the résumé viewer's tinted Download control (`bg-secondary/10` at rest)
 * - destructive: destructive fills (no token exists)
 * - outline: outline and ghost buttons (pinned by accent-fills.test.tsx)
 * - underline: Button link variant and standalone underline links
 * - overlay: the copy-code button over dark code blocks
 * - muted: nav/menu items, the mobile menu toggle, quiet buttons
 * - iconLink: résumé hero icon links
 * - navText: muted inline navigation text links, and every back link (BackButton included)
 * - breadcrumb: breadcrumbs
 * - primaryText: primary-coloured standalone text links
 * - tile: tinted link tiles
 * - pill: pills, chips, pagination links, option labels
 * - card: Card interactive variant
 * - row: table row reading aid
 * - nudge: back button motion nudge
 * - expanded: a disclosure button while aria-expanded="true" (résumé Preview PDF). Not
 *   hover-only: it carries the open state itself (primary fill and border with
 *   primary-foreground text, no hover needed), and primary-hover on hover; outranks the
 *   outline role's copper hover by variant specificity
 */
export const CONTROL_HOVER = {
  primary: 'hover:bg-primary-hover',
  secondary: 'hover:bg-secondary-hover',
  secondaryTint: 'hover:bg-secondary/20',
  destructive: 'hover:bg-destructive/90',
  outline: 'hover:bg-accent hover:text-white',
  underline: 'hover:underline',
  overlay: 'hover:bg-black/70',
  muted: 'hover:bg-muted hover:text-foreground',
  iconLink: 'hover:bg-muted hover:text-primary',
  navText: 'hover:text-primary',
  breadcrumb: 'hover:text-foreground',
  primaryText: 'hover:text-primary-hover',
  tile: 'hover:bg-primary/10 hover:border-primary/40',
  pill: 'hover:border-primary/40 hover:text-primary',
  card: 'hover:border-primary/40 hover:shadow-md',
  row: 'hover:bg-muted/50',
  nudge: 'hover:translate-x-[-2px]',
  expanded:
    'aria-expanded:bg-primary aria-expanded:text-primary-foreground aria-expanded:border-primary aria-expanded:hover:bg-primary-hover aria-expanded:hover:border-primary-hover aria-expanded:hover:text-primary-foreground',
} as const
