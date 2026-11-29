import type { ReactElement } from 'react'
import type { PieLabelRenderProps } from 'recharts'
import { chartCssVars } from '@/lib/charts'

/**
 * Recharts paints string pie labels in the slice colour; this keeps pie data
 * labels on the neutral text token instead (CHART-02).
 */
export function neutralPieLabel(format: (props: PieLabelRenderProps) => string) {
  return (props: PieLabelRenderProps): ReactElement => {
    return (
      <text
        x={props.x}
        y={props.y}
        textAnchor={props.textAnchor}
        dominantBaseline="central"
        fill={chartCssVars.text}
        className="recharts-pie-label-text"
      >
        {format(props)}
      </text>
    )
  }
}
