// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  acceptableChurnMonthWindows,
  acceptableLeadTrendMonthWindows,
} from '../../../../e2e/_helpers/months'
import { BASE_METRICS } from '../generators/base'
import { generateChurnData } from '../generators/churn'
import { generateLeadTrendData } from '../generators/lead-trends'

const INSTANTS = ['2026-12-13T18:00:00Z', '2027-01-01T05:59:59Z', '2027-01-01T06:00:00Z']

describe('e2e month oracle agrees with the generators', () => {
  it.each(INSTANTS)('at %s', (iso) => {
    const now = new Date(iso)
    const churn = generateChurnData(BASE_METRICS, 12, undefined, now).map((d) => d.month)
    const leads = generateLeadTrendData(12, undefined, now).map((d) => d.month)
    expect(acceptableChurnMonthWindows(now)[0]).toEqual(churn)
    expect(acceptableLeadTrendMonthWindows(now)[0]).toEqual(leads)
  })

  it('accepts the previous window only inside the regeneration lag', () => {
    expect(acceptableChurnMonthWindows(new Date('2027-01-01T07:00:00Z'))).toHaveLength(2)
    expect(acceptableLeadTrendMonthWindows(new Date('2027-01-01T07:00:00Z'))).toHaveLength(2)
    expect(acceptableChurnMonthWindows(new Date('2027-01-01T12:00:00Z'))).toHaveLength(1)
    expect(acceptableLeadTrendMonthWindows(new Date('2027-01-01T12:00:00Z'))).toHaveLength(1)
  })
})
