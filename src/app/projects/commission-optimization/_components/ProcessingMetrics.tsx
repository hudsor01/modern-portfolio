'use client'

import { TrendingUp } from 'lucide-react'
import { SectionCard } from '@/components/ui/section-card'
import { commissionCalculationMetrics } from '../data/constants'

export function ProcessingMetrics() {
  return (
    <SectionCard title="Commission Processing & Automation Metrics" padding="lg" className="mb-12">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {commissionCalculationMetrics.map((metric, index) => (
          <div key={index} className="p-4">
            <p className="mb-2">{metric.metric}</p>
            <p className="mb-1">{metric.value}</p>
            <p className="flex items-center gap-1">
              <TrendingUp className="w-4 h-4" />
              {metric.improvement}
            </p>
          </div>
        ))}
      </div>
    </SectionCard>
  )
}
