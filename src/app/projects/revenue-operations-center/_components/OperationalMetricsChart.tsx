'use client'
import { memo } from 'react'
import { CHART_BOX } from '@/components/charts/chart-skeleton'
import { cn } from '@/lib/utils'

import { LazyRadarChart as RadarChart } from '@/components/charts/lazy-charts'
import {
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ResponsiveContainer,
  Legend,
  Tooltip,
} from 'recharts'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'

// Operational efficiency metrics across different areas
const data = [
  {
    category: 'Sales Efficiency',
    current: 89.7,
    target: 85.0,
    industry: 78.3,
  },
  {
    category: 'Lead Quality',
    current: 94.3,
    target: 90.0,
    industry: 82.1,
  },
  {
    category: 'Process Automation',
    current: 78.4,
    target: 80.0,
    industry: 68.9,
  },
  {
    category: 'Data Accuracy',
    current: 96.8,
    target: 95.0,
    industry: 85.7,
  },
  {
    category: 'Forecast Reliability',
    current: 92.4,
    target: 88.0,
    industry: 74.6,
  },
  {
    category: 'Partner Enablement',
    current: 87.9,
    target: 85.0,
    industry: 71.2,
  },
  {
    category: 'Customer Success',
    current: 91.6,
    target: 88.0,
    industry: 79.8,
  },
  {
    category: 'Revenue Recognition',
    current: 98.2,
    target: 95.0,
    industry: 88.4,
  },
]

// One distinct paint per radar series (success/secondary/chart-2 are one colour).
const seriesColors = {
  current: chartCssVars.chart2,
  target: chartCssVars.chart1,
  industry: chartCssVars.chart4,
}

/** Radar tooltip value: every series is a percentage score. */
export function formatRadarValue(value: unknown): string {
  return `${Number(value ?? 0).toFixed(1)}%`
}

const OperationalMetricsChart = memo(function OperationalMetricsChart() {
  return (
    <div className={cn(CHART_BOX.md, 'flex flex-col')}>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <PolarGrid stroke={chartCssVars.grid} />
            <PolarAngleAxis
              dataKey="category"
              tick={{ fontSize: 12, fill: chartCssVars.axis }}
              className="text-xs"
            />
            <PolarRadiusAxis
              angle={90}
              domain={[60, 100]}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tick={{ fontSize: 12, fill: chartCssVars.axis }}
              tickFormatter={(value) => `${value}%`}
            />
            <Radar
              name="Current Performance"
              dataKey="current"
              stroke={seriesColors.current}
              fill={seriesColors.current}
              fillOpacity={0.3}
              strokeWidth={3}
            />
            <Radar
              name="Target"
              dataKey="target"
              stroke={seriesColors.target}
              fill={seriesColors.target}
              fillOpacity={0.1}
              strokeWidth={2}
              strokeDasharray="5 5"
            />
            <Radar
              name="Industry Avg"
              dataKey="industry"
              stroke={seriesColors.industry}
              fill={seriesColors.industry}
              fillOpacity={0.1}
              strokeWidth={2}
              strokeDasharray="3 3"
            />
            <Tooltip {...tooltipProps} formatter={formatRadarValue} />
            <Legend {...legendProps} />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        Operational efficiency radar showing 89.7% average performance
      </p>
    </div>
  )
})

OperationalMetricsChart.displayName = 'OperationalMetricsChart'

export default OperationalMetricsChart
