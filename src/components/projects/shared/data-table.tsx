import type { ReactNode } from 'react'

/**
 * A project tab's data table: the scroll wrapper, the header row and one body row per
 * entry. The header labels and every cell (`<td>` class, formatter, badge) stay in the
 * tab file: `children` renders one row's cells. `ruled` draws the row borders and the
 * existing ad-hoc row hover (kept verbatim; changing it is out of scope for v1.6); the
 * CLV and multi-channel tables render bare rows.
 */
export function DataTable<T>({
  headers,
  rows,
  ruled = false,
  children,
}: {
  headers: readonly string[]
  rows: readonly T[]
  ruled?: boolean
  children: (row: T) => ReactNode
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className={ruled ? 'border-b border-border' : undefined}>
            {headers.map((header, index) => (
              <th key={index} className="text-left py-3 px-4 font-semibold">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={index}
              className={
                ruled ? 'border-b border-border hover:bg-muted/50 transition-colors' : undefined
              }
            >
              {children(row)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
