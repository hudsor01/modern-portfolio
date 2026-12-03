import type { ReactNode } from 'react'

// Chart-capture plumbing shared by the revenue-kpi line chart tests. The `vi.mock` calls stay in
// each test file (hoisted per file); their factories return the stubs below
// (`async () => (await import('./_helpers')).lazyCharts`), and the file reads what they recorded
// from `captured`. Nothing here asserts.

export type Props = Record<string, unknown>
export type AxisTickFormatter = (value: number) => string

// The props the stubbed chart parts were rendered with, in render order.
export const captured: { axes: Props[]; lines: Props[]; tooltips: Props[] } = {
  axes: [],
  lines: [],
  tooltips: [],
}

// Forget everything recorded so far.
export function resetCaptured() {
  captured.axes.length = 0
  captured.lines.length = 0
  captured.tooltips.length = 0
}

const LazyLineChart = ({ children }: { children: ReactNode }) => <div>{children}</div>
const ChartWrapper = ({ children }: { children: ReactNode }) => <div>{children}</div>
const TitledChartWrapper = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h3>{title}</h3>
    {children}
  </div>
)
const ChartGrid = () => null
const ChartXAxis = () => null
const ChartYAxis = (props: Props) => {
  captured.axes.push(props)
  return null
}
const StandardTooltip = (props: Props) => {
  captured.tooltips.push(props)
  return null
}

// `@/components/charts/lazy-charts` with every part a stub; the Y axes and tooltips record their props.
export const lazyCharts = {
  LazyLineChart,
  ChartWrapper,
  ChartGrid,
  ChartXAxis,
  ChartYAxis,
  StandardTooltip,
}

// The same, with ChartWrapper rendering its `title` as an `<h3>`.
export const titledLazyCharts = { ...lazyCharts, ChartWrapper: TitledChartWrapper }

// The `Line` part of `recharts`, recording its props.
export const lineModule = {
  Line: (props: Props) => {
    captured.lines.push(props)
    return null
  },
}
