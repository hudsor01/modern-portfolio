'use client'
import { memo } from 'react'

import { CHART_BOX } from '@/components/charts/chart-skeleton'
import { LazyPieChart as PieChart } from '@/components/charts/lazy-charts'
import { Pie, Cell, Tooltip, ResponsiveContainer, type PieLabelRenderProps } from 'recharts'
import { chartCssVars, TOOLTIP_SURFACE_CLASSES } from '@/lib/charts'
import { withSlicePaints } from './lead-source-paints'
import { cn } from '@/lib/utils'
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
}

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
      <div className={cn(TOOLTIP_SURFACE_CLASSES, 'p-3')}>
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
  const leadSourceData = withSlicePaints(data)

  const total = leadSourceData.reduce((sum, item) => sum + item.value, 0)

  const formatSliceLabel = (entry: PieLabelRenderProps): string => {
    if (typeof entry.value === 'number') {
      const percentage = total > 0 ? ((entry.value / total) * 100).toFixed(0) : '0'
      return `${percentage}%`
    }
    return ''
  }

  return (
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
            stroke={chartCssVars.card}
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
  )
})

LeadSourcePieChart.displayName = 'LeadSourcePieChart'

export default LeadSourcePieChart
