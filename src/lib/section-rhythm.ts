/**
 * One vertical rhythm per section type (SCALE-04, owner decisions 2026-11-28).
 *
 * - top: the first block of every page. 84px above / 56px below under `lg`, 112px / 70px
 *   from `lg` (values at the 14px root; `lg` = 64rem = 1024px, independent of the root).
 * - band: a content band inside a page, 56px each side, 70px from `lg`.
 * - cta: a closing call to action. Equal to band by owner choice A.
 *
 * The strings are written out in full so the Tailwind scanner (`@source '../'`) emits
 * them. Sites compose them with `cn()` and carry a matching `data-rhythm` attribute.
 * Spacing inside a shell (stacks, card gaps, empty states) is not a section and stays
 * with its component. Guard: src/lib/__tests__/section-rhythm.test.ts.
 */
export const SECTION_RHYTHM = {
  top: 'pt-24 pb-16 lg:pt-32 lg:pb-20',
  band: 'py-16 lg:py-20',
  cta: 'py-16 lg:py-20',
} as const

export type SectionRhythm = keyof typeof SECTION_RHYTHM
