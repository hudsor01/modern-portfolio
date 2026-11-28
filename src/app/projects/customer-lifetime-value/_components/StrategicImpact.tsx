'use client'

import { clvMetrics } from '../data/constants'
import { formatCompactCurrency } from '@/lib/data-formatters'
import { Card } from '@/components/ui/card'

export function StrategicImpact() {
  return (
    <div className="bg-secondary/10 border border-border rounded-xl p-6">
      <h2 className="look-h3 mb-4">Advanced CLV Analytics & Predictive Intelligence Impact</h2>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card padding="sm" className="text-center">
          <div className="text-(length:--font-size-2xl) font-semibold tracking-(--letter-spacing-tight) text-secondary mb-1">
            94.3%
          </div>
          <div className="typography-small text-muted-foreground">
            Machine Learning Prediction Accuracy
          </div>
        </Card>
        <Card padding="sm" className="text-center">
          <div className="text-(length:--font-size-2xl) font-semibold tracking-(--letter-spacing-tight) text-accent mb-1">
            {formatCompactCurrency(clvMetrics.revenueImpact)}
          </div>
          <div className="typography-small text-muted-foreground">
            Predicted Revenue Impact (24-month forecast)
          </div>
        </Card>
        <Card padding="sm" className="text-center">
          <div className="text-(length:--font-size-2xl) font-semibold tracking-(--letter-spacing-tight) text-primary mb-1">
            5
          </div>
          <div className="typography-small text-muted-foreground">
            Customer Segments (RFM + Behavioral Analysis)
          </div>
        </Card>
      </div>
    </div>
  )
}
