'use client'

import { LazyComposedChart as ComposedChart } from '@/components/charts/lazy-charts'
import {
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Area,
} from 'recharts'
import { chartCssVars, legendProps, tooltipProps } from '@/lib/charts'
import { ChartHeader } from '@/components/ui/chart-container'

type TrendDatum = {
  month: string
  leads: number
  conversions: number
}

type TrendsChartProps = {
  data: TrendDatum[]
}

export function TrendsChart({ data }: TrendsChartProps) {
  return (
    <div className="glass rounded-2xl p-8 hover:bg-white/[0.07] transition-all duration-300 ease-out">
      <ChartHeader
        title="Lead Generation Trends"
        description="Monthly lead volume and conversion tracking"
        headingLevel={2}
        className="mb-6"
      />
      <div className="h-full w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="leadGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={chartCssVars.primary} stopOpacity={0.3} />
                <stop offset="95%" stopColor={chartCssVars.primary} stopOpacity={0} />
              </linearGradient>
              <linearGradient id="conversionGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={chartCssVars.success} stopOpacity={0.3} />
                <stop offset="95%" stopColor={chartCssVars.success} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={chartCssVars.grid} vertical={false} />
            <XAxis dataKey="month" stroke={chartCssVars.axis} fontSize={12} />
            <YAxis stroke={chartCssVars.axis} fontSize={12} />
            <Tooltip {...tooltipProps} />
            <Legend {...legendProps} />
            <Area
              type="monotone"
              dataKey="leads"
              stroke="none"
              fill="url(#leadGradient)"
              legendType="none"
              tooltipType="none"
            />
            <Line
              type="monotone"
              dataKey="leads"
              stroke={chartCssVars.primary}
              strokeWidth={3}
              dot={{ fill: chartCssVars.primary, r: 4 }}
              name="Leads"
            />
            <Area
              type="monotone"
              dataKey="conversions"
              stroke="none"
              fill="url(#conversionGradient)"
              legendType="none"
              tooltipType="none"
            />
            <Line
              type="monotone"
              dataKey="conversions"
              stroke={chartCssVars.success}
              strokeWidth={3}
              dot={{ fill: chartCssVars.success, r: 4 }}
              name="Conversions"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
