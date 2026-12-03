import type { ReactNode } from 'react'

/**
 * A muted card of label/value rows under an icon heading (commission-optimization's
 * AutomationTab). Labels, values and the icon (with its colour class) stay in the tab
 * file. The chrome string matches FeatureCard's; FeatureCard itself is left untouched
 * so no other project's client chunk changes.
 */
export function MetricRowsCard({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  return (
    <div className="bg-muted/50 rounded-xl p-6 border border-border">
      <h3 className="mb-4 flex items-center gap-2">
        {icon}
        {title}
      </h3>
      <div className="space-y-3">{children}</div>
    </div>
  )
}

const VALUE_CLASSES = {
  default: 'font-medium',
  /** The "before" figure. */
  muted: 'font-medium text-muted-foreground',
  /** The improvement. */
  positive: 'font-medium text-secondary',
} as const

/** One `label: value` row; the value is the row's children. */
export function MetricRow({
  label,
  tone = 'default',
  children,
}: {
  label: string
  tone?: keyof typeof VALUE_CLASSES
  children: ReactNode
}) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={VALUE_CLASSES[tone]}>{children}</span>
    </div>
  )
}
