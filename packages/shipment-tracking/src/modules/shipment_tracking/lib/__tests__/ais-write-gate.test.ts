import { describe, it, expect } from 'vitest'
import { canWriteAisTimestamp } from '../timestamp-utils'
import type { ShipmentTimestampEntry, TimestampSource } from '../timestamp-utils'

const entry = (source: TimestampSource, updatedAt = '2026-02-18T10:00:00Z'): ShipmentTimestampEntry => ({
  value: '2026-02-24T15:30:00Z',
  offset: null,
  source,
  updatedAt,
})

describe('canWriteAisTimestamp (AIS write-gate)', () => {
  it('TC-TRACK-AIS-010a: allows writing when there are no entries yet', () => {
    expect(canWriteAisTimestamp(undefined)).toBe(true)
    expect(canWriteAisTimestamp(null)).toBe(true)
    expect(canWriteAisTimestamp([])).toBe(true)
  })

  it('TC-TRACK-AIS-010b: allows writing when only ais entries exist (refresh)', () => {
    expect(canWriteAisTimestamp([entry('ais'), entry('ais', '2026-02-19T10:00:00Z')])).toBe(true)
  })

  it('TC-TRACK-AIS-010c: refuses when ANY authoritative source is present', () => {
    expect(canWriteAisTimestamp([entry('carrier_api')])).toBe(false)
    expect(canWriteAisTimestamp([entry('port')])).toBe(false)
    expect(canWriteAisTimestamp([entry('edi')])).toBe(false)
    expect(canWriteAisTimestamp([entry('manual')])).toBe(false)
  })

  it('TC-TRACK-AIS-010d: refuses even when ais is the most recent entry', () => {
    // AIS updated later than carrier — latest-wins would surface AIS, so the
    // gate must still refuse the (next) AIS write against an authoritative field.
    const entries = [
      entry('carrier_api', '2026-02-18T10:00:00Z'),
      entry('ais', '2026-02-20T10:00:00Z'),
    ]
    expect(canWriteAisTimestamp(entries)).toBe(false)
  })
})
