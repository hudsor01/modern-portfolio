import { chartCssVars } from '@/lib/charts'

type SlicePaint = { fill: string; fillOpacity: number }

// The live dataset has 7 sources. chart-5 is too close to chart-1 to share a chart and
// none of the sources is a loss (so no destructive), which leaves chart-1..chart-4 plus
// three tints (fillOpacity over the chart surface), each kept off its own token's
// neighbours. Measured against --color-card: chart-1 @ 0.6 = 3.63:1,
// chart-2 @ 0.7 = 3.49:1, chart-3 @ 0.8 = 3.45:1.
export const SLICE_PAINTS: readonly SlicePaint[] = [
  { fill: chartCssVars.chart1, fillOpacity: 1 },
  { fill: chartCssVars.chart2, fillOpacity: 1 },
  { fill: chartCssVars.chart3, fillOpacity: 1 },
  { fill: chartCssVars.chart4, fillOpacity: 1 },
  { fill: chartCssVars.chart1, fillOpacity: 0.6 },
  { fill: chartCssVars.chart2, fillOpacity: 0.7 },
  { fill: chartCssVars.chart3, fillOpacity: 0.8 },
]

/** Each datum plus its slice colour and opacity. SLICE_PAINTS is the only source of slice colours (guarded for distinctness). */
export function withSlicePaints<T extends object>(data: T[]) {
  return data.map((item, index) => {
    const paint = SLICE_PAINTS[index % SLICE_PAINTS.length] as SlicePaint
    return { ...item, color: paint.fill, fillOpacity: paint.fillOpacity }
  })
}
