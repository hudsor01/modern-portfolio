'use client'
import { memo } from 'react'

import { LazyLineChart as LineChart } from '@/components/charts/lazy-charts'
import { Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { chartCssVars, chartTints, legendProps, tooltipProps } from '@/lib/charts'

// Touchpoint sequence analysis data
const data = [
  {
    position: '1st Touch',
    paidSearch: 38.2,
    email: 12.4,
    social: 28.6,
    organic: 15.8,
    direct: 5.0,
  },
  {
    position: '2nd Touch',
    paidSearch: 22.1,
    email: 18.7,
    social: 24.3,
    organic: 19.4,
    direct: 15.5,
  },
  {
    position: '3rd Touch',
    paidSearch: 15.8,
    email: 24.2,
    social: 18.9,
    organic: 22.1,
    direct: 19.0,
  },
  {
    position: '4th Touch',
    paidSearch: 12.3,
    email: 28.5,
    social: 14.2,
    organic: 24.8,
    direct: 20.2,
  },
  {
    position: '5th Touch',
    paidSearch: 8.9,
    email: 31.2,
    social: 11.5,
    organic: 26.4,
    direct: 22.0,
  },
  { position: '6th Touch', paidSearch: 6.4, email: 33.8, social: 9.1, organic: 28.1, direct: 22.6 },
  { position: '7th Touch', paidSearch: 4.2, email: 35.4, social: 7.8, organic: 29.2, direct: 23.4 },
  {
    position: 'Final Touch',
    paidSearch: 2.1,
    email: 38.6,
    social: 5.2,
    organic: 31.5,
    direct: 22.6,
  },
]

// Five categorical series on one plot. chart-5 is too close to chart-1 to tell apart
// here, so the fifth series is the chart-1 tint (an opaque colour, so the legend icon
// shows it too). Recharts' Legend lists the entries by name (itemSorter 'value').
const seriesColors = {
  paidSearch: chartCssVars.chart3,
  email: chartCssVars.chart2,
  social: chartCssVars.chart1,
  organic: chartCssVars.chart4,
  direct: chartTints.chart1,
}

const TouchpointAnalysisChart = memo(function TouchpointAnalysisChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis
              dataKey="position"
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              angle={-45}
              textAnchor="end"
              height={80}
            />
            <YAxis
              stroke={chartCssVars.axis}
              fontSize={12}
              tickLine={false}
              axisLine={{ stroke: chartCssVars.axisLine }}
              tickFormatter={(value) => `${value}%`}
              domain={[0, 40]}
            />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name, item) => {
                const safeName = String(name ?? '')
                const key = String(item?.dataKey ?? '')
                const safeValue = Number(value ?? 0)
                const labels: Record<string, string> = {
                  paidSearch: 'Paid Search',
                  email: 'Email Marketing',
                  social: 'Social Media',
                  organic: 'Organic Search',
                  direct: 'Direct Traffic',
                }
                return [`${safeValue}%`, labels[key] || safeName]
              }}
            />
            <Legend {...legendProps} />
            <Line
              type="monotone"
              dataKey="paidSearch"
              stroke={seriesColors.paidSearch}
              strokeWidth={3}
              dot={{ fill: seriesColors.paidSearch, strokeWidth: 2, r: 4 }}
              name="Paid Search"
            />
            <Line
              type="monotone"
              dataKey="email"
              stroke={seriesColors.email}
              strokeWidth={3}
              dot={{ fill: seriesColors.email, strokeWidth: 2, r: 4 }}
              name="Email Marketing"
            />
            <Line
              type="monotone"
              dataKey="social"
              stroke={seriesColors.social}
              strokeWidth={3}
              dot={{ fill: seriesColors.social, strokeWidth: 2, r: 4 }}
              name="Social Media"
            />
            <Line
              type="monotone"
              dataKey="organic"
              stroke={seriesColors.organic}
              strokeWidth={3}
              dot={{ fill: seriesColors.organic, strokeWidth: 2, r: 4 }}
              name="Organic Search"
            />
            <Line
              type="monotone"
              dataKey="direct"
              stroke={seriesColors.direct}
              strokeWidth={3}
              dot={{ fill: seriesColors.direct, strokeWidth: 2, r: 4 }}
              name="Direct Traffic"
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        Touchpoint sequence analysis showing channel contribution evolution across customer journey
        positions
      </p>
    </div>
  )
})

TouchpointAnalysisChart.displayName = 'TouchpointAnalysisChart'

export default TouchpointAnalysisChart
