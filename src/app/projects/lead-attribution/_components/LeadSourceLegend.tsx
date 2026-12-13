import { withSlicePaints } from './lead-source-paints'

type LeadSourceLegendProps = {
  data: Array<{ name: string; value: number; growth?: string }>
}

/**
 * Legend for the lead-source pie. Rendered outside the lazy pie module so the pie's
 * skeleton and loaded box are the same size and nothing below shifts when it loads.
 */
export function LeadSourceLegend({ data }: LeadSourceLegendProps) {
  const leadSourceData = withSlicePaints(data)
  const total = leadSourceData.reduce((sum, item) => sum + item.value, 0)

  return (
    <div className="mt-6 grid grid-cols-2 gap-3">
      {leadSourceData.map((source) => {
        const share = total > 0 ? source.value / total : 0
        const percentage = (share * 100).toFixed(1)

        return (
          <div key={source.name} className="flex items-center gap-3 p-3">
            <div
              className="w-4 h-4 rounded-full shrink-0"
              style={{ backgroundColor: source.color, opacity: source.fillOpacity }}
            />
            <div className="flex-1 min-w-0">
              <p className="truncate">{source.name}</p>
              <p className="typography-small">
                {percentage}% • {source.growth}
              </p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
