'use client'

import { attributionModels } from '../data/constants'
import { formatCurrency, formatPercent } from '../utils'
import { ChartHeader } from '@/components/ui/chart-container'
import { DataTable } from '@/components/projects/shared/data-table'

export function ModelsTab() {
  return (
    <div className="p-6 mb-8">
      <ChartHeader
        title="Attribution Model Performance & ROI Comparison"
        description="Comprehensive analysis of attribution methodologies from traditional to machine learning approaches"
        headingLevel={2}
        className="mb-4"
      />

      <DataTable
        headers={['Attribution Model', 'Accuracy', 'Conversions', 'Attributed ROI']}
        rows={attributionModels}
      >
        {(model) => (
          <>
            <td className="py-4 px-4 font-medium">{model.model}</td>
            <td className="py-4 px-4">
              <span
                className={`px-2 py-1 rounded-full text-xs font-medium ${
                  model.accuracy >= 90
                    ? 'bg-success/20 text-success'
                    : model.accuracy >= 80
                      ? 'bg-warning/20 text-warning-text'
                      : 'bg-destructive/20 text-destructive'
                }`}
              >
                {formatPercent(model.accuracy)}
              </span>
            </td>
            <td className="py-4 px-4">{model.conversions.toLocaleString()}</td>
            <td className="py-4 px-4">{formatCurrency(model.roi)}</td>
          </>
        )}
      </DataTable>
    </div>
  )
}
