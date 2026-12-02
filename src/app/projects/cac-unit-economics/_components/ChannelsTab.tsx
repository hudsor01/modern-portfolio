'use client'

import { SectionCard } from '@/components/ui/section-card'
import { DataTable } from '@/components/projects/shared/data-table'
import { channelPerformance } from '../data/constants'
import { formatCurrency } from '@/lib/data-formatters'

export function ChannelsTab() {
  return (
    <SectionCard
      title="Partner Channel ROI & Acquisition Efficiency Analysis"
      description="Data-driven partner channel optimization revealing certified partners achieve 7:1 LTV:CAC efficiency vs 1.8:1 for direct sales"
    >
      <DataTable
        headers={['Channel', 'CAC', 'LTV', 'Customers', 'Efficiency']}
        rows={channelPerformance}
        ruled
      >
        {(channel) => (
          <>
            <td className="py-4 px-4 font-medium">{channel.channel}</td>
            <td className="py-4 px-4">{formatCurrency(channel.cac)}</td>
            <td className="py-4 px-4">{formatCurrency(channel.ltv)}</td>
            <td className="py-4 px-4">{channel.customers.toLocaleString()}</td>
            <td className="py-4 px-4">
              <span
                className={`px-2 py-1 rounded-full text-xs font-medium ${
                  channel.efficiency >= 5
                    ? 'bg-success/10 text-success'
                    : channel.efficiency >= 3
                      ? 'bg-warning/10 text-warning-text'
                      : 'bg-destructive/10 text-destructive'
                }`}
              >
                {channel.efficiency.toFixed(1)}:1
              </span>
            </td>
          </>
        )}
      </DataTable>
    </SectionCard>
  )
}
