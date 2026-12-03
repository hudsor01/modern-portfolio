import type { ReactNode } from 'react'
import { SectionCard } from '@/components/ui/section-card'

/**
 * Markup for a project's STAR case study (Situation / Task / Action / Result / Key
 * Learnings). These components carry wrappers and class strings only: every sentence,
 * list item, heading and figure stays in the project's own `NarrativeSections.tsx`,
 * which is the sourcing corpus (`src/data/__tests__/sourcing.ts`). Each class string is
 * written out whole so `narrative-typography.test.ts` and `classes-generated.test.ts`
 * read it literally. Variants exist only where a project renders a different DOM today.
 */

const STACK_CLASSES = {
  /** Every narrative but partnership-program-implementation. */
  default: 'space-y-12 mt-12',
  /** partnership-program-implementation. */
  spacious: 'space-y-16 mb-16',
} as const

/** The narrative's outer stack of section cards. */
export function NarrativeStack({
  layout = 'default',
  children,
}: {
  layout?: keyof typeof STACK_CLASSES
  children: ReactNode
}) {
  return <div className={STACK_CLASSES[layout]}>{children}</div>
}

const SECTION_STACK_CLASSES = {
  /** Situation, Task, Action and Key Learnings. */
  default: 'space-y-4 text-muted-foreground',
  /** Result (and partnership-program-implementation's Action). */
  loose: 'space-y-6 text-muted-foreground',
} as const

/** A titled SectionCard whose body is the muted prose stack. */
export function NarrativeSection({
  title,
  padding,
  stack = 'default',
  children,
}: {
  title: string
  /** Only churn-retention and partnership-program-implementation pass `lg`. */
  padding?: 'lg'
  stack?: keyof typeof SECTION_STACK_CLASSES
  children: ReactNode
}) {
  return (
    <SectionCard title={title} padding={padding}>
      <div className={SECTION_STACK_CLASSES[stack]}>{children}</div>
    </SectionCard>
  )
}

/** One prose paragraph at body size and prose measure; `spaced` adds the closing `mt-4`. */
export function NarrativeParagraph({
  spaced = false,
  children,
}: {
  spaced?: boolean
  children: ReactNode
}) {
  return (
    <p className={spaced ? 'max-w-prose text-base mt-4' : 'max-w-prose text-base'}>{children}</p>
  )
}

const BULLET_LIST_CLASSES = {
  /** FeatureCard lists. */
  compact: 'max-w-prose list-disc list-inside space-y-1',
  /** cac-unit-economics' FeatureCard lists. */
  compactMuted: 'max-w-prose list-disc list-inside space-y-1 text-muted-foreground',
  /** Key Learnings columns (and partnership-program-implementation's FeatureCard lists). */
  relaxed: 'max-w-prose list-disc list-inside space-y-2',
  /** Task mandates and the Result outcomes. */
  indented: 'max-w-prose list-disc list-inside space-y-2 ml-4',
} as const

/**
 * A disc list at prose measure, one `<li>` per item. Items are the project's own copy:
 * a string literal for plain text, a fragment when the text interleaves an expression.
 * String literals keep each project's lists distinct to fallow, which blinds JSX text
 * (so `<li>` children runs would clone across projects) but not string literals.
 */
export function BulletList({
  variant,
  items,
}: {
  variant: keyof typeof BULLET_LIST_CLASSES
  items: readonly ReactNode[]
}) {
  return (
    <ul className={BULLET_LIST_CLASSES[variant]}>
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  )
}

/**
 * Two columns from `md`: FeatureCards after the Action lead-in (`spaced` adds `mt-6`) or the
 * Key Learnings insight columns.
 */
export function NarrativeColumns({
  spaced = false,
  children,
}: {
  spaced?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={
        spaced
          ? 'grid grid-cols-1 md:grid-cols-2 gap-6 mt-6'
          : 'grid grid-cols-1 md:grid-cols-2 gap-6'
      }
    >
      {children}
    </div>
  )
}

/**
 * An `<h3>` over a bullet list: the Result outcomes (`indented`) or one Key Learnings
 * column (`relaxed`). `spaced` adds `mt-6` (partnership-program-implementation); note
 * NarrativeParagraph's `spaced` is `mt-4`.
 */
export function HeadedList({
  heading,
  list,
  spaced = false,
  items,
}: {
  heading: string
  list: 'relaxed' | 'indented'
  spaced?: boolean
  items: readonly ReactNode[]
}) {
  return (
    <div className={spaced ? 'space-y-3 mt-6' : 'space-y-3'}>
      <h3>{heading}</h3>
      <BulletList variant={list} items={items} />
    </div>
  )
}

const RESULT_GRID_CLASSES = {
  /** deal-funnel. */
  two: 'grid grid-cols-1 md:grid-cols-2 gap-4',
  three: 'grid grid-cols-1 md:grid-cols-3 gap-4',
  four: 'grid grid-cols-1 md:grid-cols-4 gap-4',
  /** commission-optimization's second grid, after the outcomes. */
  fourSpaced: 'grid grid-cols-1 md:grid-cols-4 gap-4 mt-6',
  /** partnership-program-implementation. */
  twoThenFour: 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4',
} as const

/** A grid of ResultCards. */
export function ResultCardGrid({
  layout,
  children,
}: {
  layout: keyof typeof RESULT_GRID_CLASSES
  children: ReactNode
}) {
  return <div className={RESULT_GRID_CLASSES[layout]}>{children}</div>
}
