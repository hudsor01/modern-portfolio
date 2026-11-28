'use client'

import { TrendingUp, TrendingDown } from 'lucide-react'
import { departmentMetrics } from '../data/constants'
import { ChartHeader } from '@/components/ui/chart-container'

export function OperationsTab() {
  return (
    <div className="space-y-8 mb-12">
      {departmentMetrics.map((dept, index) => (
        <div
          key={index}
          className="glass rounded-2xl p-8 hover:bg-white/[0.07] transition-colors duration-300 ease-out"
        >
          {/* Avoid "Operations Operations" when the department is itself "Operations" */}
          <ChartHeader
            title={
              dept.department === 'Operations' ? 'Operations' : `${dept.department} Operations`
            }
            headingLevel={3}
            className="mb-6"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {dept.metrics.map((metric, metricIndex) => (
              <div key={metricIndex} className="bg-white/5 rounded-xl p-4 border border-white/10">
                <p className="typography-small mb-2">{metric.name}</p>
                <p className="text-(length:--font-size-2xl) font-semibold tracking-(--letter-spacing-tight) mb-1">
                  {metric.value}
                </p>
                <p className={`flex items-center gap-1 ${metric.positive ? '' : ''}`}>
                  {metric.positive ? (
                    <TrendingUp className="w-4 h-4" />
                  ) : (
                    <TrendingDown className="w-4 h-4" />
                  )}
                  {metric.change}
                </p>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
