'use client'
import { memo } from 'react'
import { formatCompactCurrency } from '@/lib/data-formatters'

import { LazyPieChart as PieChart } from '@/components/charts/lazy-charts'
import { Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { neutralPieLabel } from '@/components/charts/pie-label'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'

// Partner revenue distribution demonstrating 80/20 rule
const data = [
  {
    name: 'Top Partners',
    value: 80.2,
    revenue: 725840,
    count: 7,
    color: chartCssVars.primary,
  },
  {
    name: 'Middle Partners',
    value: 17.1,
    revenue: 154689,
    count: 20,
    color: chartCssVars.secondary,
  },
  {
    name: 'Bottom Partners',
    value: 2.7,
    revenue: 23858,
    count: 7,
    color: chartCssVars.chart4,
  },
]

const COLORS = data.map((item) => item.color)

const RevenueContributionChart = memo(function RevenueContributionChart() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              labelLine={false}
              label={neutralPieLabel((p) => `${p.name}: ${p.value}%`)}
              outerRadius={100}
              fill={chartCssVars.chart3}
              stroke={chartCssVars.card}
              dataKey="value"
            >
              {data.map((_, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              {...tooltipProps}
              formatter={(value, name, props: unknown) => {
                if (value === undefined) return ['', String(name ?? '')]
                const payload = (props as { payload?: (typeof data)[0] })?.payload
                if (!payload) return [String(value), String(name ?? '')]
                // One string: DefaultTooltipContent renders an array value as adjacent
                // React children with no separator.
                return [
                  `${value}% (${formatCompactCurrency(payload.revenue)}), ${payload.count} partners`,
                  String(name ?? ''),
                ]
              }}
            />
            <Legend {...legendProps} verticalAlign="bottom" height={36} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-4 text-center italic">
        Channel revenue distribution following the Pareto principle (80/20): the top partners
        generate 80% of revenue
      </p>
    </div>
  )
})

RevenueContributionChart.displayName = 'RevenueContributionChart'

export default RevenueContributionChart
