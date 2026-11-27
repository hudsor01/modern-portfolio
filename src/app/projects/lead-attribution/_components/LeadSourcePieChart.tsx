'use client'
import { memo } from 'react'

import { CHART_BOX } from '@/components/charts/chart-skeleton'
import { LazyPieChart as PieChart } from '@/components/charts/lazy-charts'
import { Pie, Cell, Tooltip, ResponsiveContainer, type PieLabelRenderProps } from 'recharts'
import { chartCssVars } from '@/lib/charts'
import { neutralPieLabel } from '@/components/charts/pie-label'

interface LeadSourceTooltipProps {
  /** Sum of all slice values, supplied by the chart for the share percentage. */
  total: number
  active?: boolean
  payload?: Array<{
    name: string
    value: number
    payload: {
      name: string
      value: number
      growth?: string
    }
  }>
}

type LeadSourceDatum = {
  name: string
  value: number
  growth?: string
  color?: string
}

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

type LeadSourcePieChartProps = {
  data: LeadSourceDatum[]
}

// Module-level so recharts gets a stable component type; it renders an element
// `content` via cloneElement(content, props), which keeps the `total` prop.
export function LeadSourceTooltip({ total, active, payload }: LeadSourceTooltipProps) {
  if (active && payload && payload.length > 0 && payload[0]?.payload) {
    const data = payload[0].payload
    const percentage = ((data.value / total) * 100).toFixed(1)

    return (
      <div className="p-3 rounded-xl bg-popover/95 backdrop-blur-xs border border-border">
        <p>{data.name}</p>
        <p className="typography-small">
          Leads: <span className="font-medium text-foreground">{data.value.toLocaleString()}</span>
        </p>
        <p className="typography-small">
          Share: <span className="font-medium text-foreground">{percentage}%</span>
        </p>
        {data.growth ? (
          <p className="typography-small">
            Performance: <span className="font-medium text-success">{data.growth}</span>
          </p>
        ) : null}
      </div>
    )
  }
  return null
}

const LeadSourcePieChart = memo(function LeadSourcePieChart({ data }: LeadSourcePieChartProps) {
  const leadSourceData = data.map((item, index) => {
    const paint = SLICE_PAINTS[index % SLICE_PAINTS.length] as SlicePaint
    return item.color
      ? { ...item, color: item.color, fillOpacity: 1 }
      : { ...item, color: paint.fill, fillOpacity: paint.fillOpacity }
  })

  const total = leadSourceData.reduce((sum, item) => sum + item.value, 0)

  const formatSliceLabel = (entry: PieLabelRenderProps): string => {
    if (typeof entry.value === 'number') {
      const percentage = total > 0 ? ((entry.value / total) * 100).toFixed(0) : '0'
      return `${percentage}%`
    }
    return ''
  }

  return (
    <div className="w-full">
      <div className={CHART_BOX.lg}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={leadSourceData}
              cx="50%"
              cy="50%"
              labelLine={false}
              label={neutralPieLabel(formatSliceLabel)}
              outerRadius={120}
              fill={chartCssVars.chart3}
              dataKey="value"
              animationBegin={0}
              animationDuration={1500}
            >
              {leadSourceData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} fillOpacity={entry.fillOpacity} />
              ))}
            </Pie>
            <Tooltip content={<LeadSourceTooltip total={total} />} />
          </PieChart>
        </ResponsiveContainer>
      </div>

      {/* Legend Grid */}
      <div className="mt-6 grid grid-cols-2 gap-3">
        {leadSourceData.map((source) => {
          const percentage = ((source.value / total) * 100).toFixed(1)

          return (
            <div
              key={source.name}
              className="flex items-center gap-3 p-3 bg-white/5 rounded-xl hover:bg-white/10 transition-all duration-300 ease-out"
            >
              <div
                className="w-4 h-4 rounded-full shrink-0"
                style={{ backgroundColor: source.color, opacity: source.fillOpacity }}
              />
              <div className="flex-1 min-w-0">
                <p className="truncate">{source.name}</p>
                <p className="typography-small">
                  {percentage}% • {source.growth}
                </p>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
})

LeadSourcePieChart.displayName = 'LeadSourcePieChart'

export default LeadSourcePieChart
