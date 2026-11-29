'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyScatterChart as ScatterChart } from '@/components/charts/lazy-charts'
import {
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
  DefaultTooltipContent,
  type TooltipPayloadEntry,
} from 'recharts'
import { chartCssVars, tooltipProps } from '@/lib/charts'

// Channel performance data for scatter plot
const data = [
  {
    channel: 'Email Marketing',
    attribution: 25.5,
    roi: 30.0,
    cost: 95000,
    revenue: 2850000,
    size: 2104,
  },
  {
    channel: 'Organic Search',
    attribution: 17.7,
    roi: 33.8,
    cost: 65000,
    revenue: 2200000,
    size: 1456,
  },
  {
    channel: 'Paid Search',
    attribution: 22.4,
    roi: 8.2,
    cost: 285000,
    revenue: 2340000,
    size: 1847,
  },
  {
    channel: 'Social Media',
    attribution: 15.0,
    roi: 8.7,
    cost: 180000,
    revenue: 1560000,
    size: 1234,
  },
  { channel: 'Direct Traffic', attribution: 12.0, roi: 999, cost: 0, revenue: 1890000, size: 987 },
  { channel: 'Display Ads', attribution: 9.2, roi: 4.5, cost: 220000, revenue: 980000, size: 756 },
]

// Normalize ROI for visualization (cap at 50 for direct traffic)
const normalizedData = data.map((d) => ({
  ...d,
  displayROI: d.roi === 999 ? 50 : d.roi,
}))

type ChannelPaint = { fill: string; fillOpacity: number }

// Six channels on one plot. chart-5 is too close to chart-1 to tell apart here, so
// Direct Traffic and Display Ads are tints (fillOpacity over --color-card): chart-1 at
// 0.6 = 3.63:1, chart-2 at 0.7 = 3.49:1. None of these channels is a loss, so
// destructive is not used.
const CHANNEL_PAINTS: Record<string, ChannelPaint> = {
  'Email Marketing': { fill: chartCssVars.chart2, fillOpacity: 1 },
  'Organic Search': { fill: chartCssVars.chart1, fillOpacity: 1 },
  'Paid Search': { fill: chartCssVars.chart3, fillOpacity: 1 },
  'Social Media': { fill: chartCssVars.chart4, fillOpacity: 1 },
  'Direct Traffic': { fill: chartCssVars.chart1, fillOpacity: 0.6 },
  'Display Ads': { fill: chartCssVars.chart2, fillOpacity: 0.7 },
}

const FALLBACK_PAINT: ChannelPaint = { fill: chartCssVars.chart4, fillOpacity: 1 }

const getChannelPaint = (channel: string): ChannelPaint => CHANNEL_PAINTS[channel] ?? FALLBACK_PAINT

type ChannelDatum = (typeof normalizedData)[number]

// A scatter point's tooltip payload has one entry per axis (x and y), so a formatter
// that returns the whole summary repeats it. The channel becomes the label and each
// figure its own row.
export function channelTooltipRows(point: ChannelDatum): TooltipPayloadEntry[] {
  const row = (name: string, value: string, dataKey: string): TooltipPayloadEntry => ({
    name,
    value,
    dataKey,
    graphicalItemId: dataKey,
  })
  return [
    row('Attribution', `${point.attribution}%`, 'attribution'),
    row('ROI', point.roi === 999 ? '∞' : `${point.roi}x`, 'roi'),
    row('Cost', formatCompactCurrency(point.cost), 'cost'),
    row('Revenue', formatCompactCurrency(point.revenue), 'revenue'),
    row('Conversions', point.size.toLocaleString(), 'size'),
  ]
}

export function ChannelTooltipContent({
  active,
  payload,
}: {
  active?: boolean
  payload?: ReadonlyArray<{ payload?: ChannelDatum }>
}) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return (
    <DefaultTooltipContent
      {...tooltipProps}
      label={point.channel}
      payload={channelTooltipRows(point)}
    />
  )
}

const ChannelROIChart = memo(function ChannelROIChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart data={normalizedData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} />
            <XAxis
              type="number"
              dataKey="attribution"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${value}%`}
              domain={[5, 30]}
              label={{
                value: 'Attribution %',
                position: 'insideBottom',
                offset: -10,
                style: { textAnchor: 'middle', fill: chartCssVars.axis },
              }}
            />
            <YAxis
              type="number"
              dataKey="displayROI"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => (value === 50 ? '∞' : `${value}x`)}
              domain={[0, 50]}
              label={{
                value: 'ROI',
                angle: -90,
                position: 'insideLeft',
                style: { textAnchor: 'middle', fill: chartCssVars.axis },
              }}
            />
            <Tooltip {...tooltipProps} content={ChannelTooltipContent} />
            <Scatter name="Channels" data={normalizedData} fill={chartCssVars.chart3}>
              {normalizedData.map((entry, index) => (
                <Cell key={`cell-${index}`} {...getChannelPaint(entry.channel)} />
              ))}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        Channel attribution vs ROI scatter analysis revealing optimal investment allocation and
        performance optimization opportunities
      </p>
    </div>
  )
})

ChannelROIChart.displayName = 'ChannelROIChart'

export default ChannelROIChart
