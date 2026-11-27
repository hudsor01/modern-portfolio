// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatRadarValue } from '../OperationalMetricsChart'

describe('OperationalMetricsChart tooltip', () => {
  it('formats radar scores as one-decimal percentages', () => {
    expect(formatRadarValue(89.7)).toBe('89.7%')
    expect(formatRadarValue(85)).toBe('85.0%')
    expect(formatRadarValue(undefined)).toBe('0.0%')
  })

  it('renders a Recharts Tooltip with the neutral tooltip props and that formatter', () => {
    const src = readFileSync(
      join(
        process.cwd(),
        'src/app/projects/revenue-operations-center/_components/OperationalMetricsChart.tsx'
      ),
      'utf8'
    )
    expect(src).toContain('<Tooltip {...tooltipProps} formatter={formatRadarValue} />')
  })
})
