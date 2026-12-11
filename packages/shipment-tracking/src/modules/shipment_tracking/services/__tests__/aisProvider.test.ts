import { describe, it, expect, vi } from 'vitest'
import { AisProvider, pickBestVesselMatch, normalizeVesselName } from '../aisProvider'
import type { OctopusClientConfig, OctopusVessel, OctopusVesselMatch } from '../../lib/octopus-client'

const CFG: OctopusClientConfig = { baseUrl: 'https://octopus.example/api', apiKey: 'k' }

function vessel(over: Partial<OctopusVessel> = {}): OctopusVessel {
  return {
    imo: 9952696, mmsi: 563296100, name: 'ONE REASSURANCE', callSign: null, shipType: 'Container',
    status: null, latitude: null, longitude: null, heading: null, positionAt: null,
    destination: null, destinationLocode: null, ...over,
  }
}

// AisProvider never touches the ORM for vessel resolution; a throwing em proves it.
const emThatThrows = () => { throw new Error('em must not be used for vessel resolution') }

describe('normalizeVesselName', () => {
  it('drops the voyage suffix, collapses spaces, upper-cases', () => {
    expect(normalizeVesselName('RONG YI 28 / 109S')).toBe('RONG YI 28')
    expect(normalizeVesselName('  one   reassurance ')).toBe('ONE REASSURANCE')
  })
})

describe('pickBestVesselMatch', () => {
  const m = (over: Partial<OctopusVesselMatch>): OctopusVesselMatch =>
    ({ imo: null, mmsi: null, name: 'X', shipType: null, ...over })

  it('TC-TRACK-AIS-007: prefers an exact name match carrying an IMO', () => {
    const picked = pickBestVesselMatch('APL CALIFORNIA', [
      m({ name: 'APL CALIFORNIA II', mmsi: 1 }),
      m({ name: 'APL CALIFORNIA', imo: 9350044, mmsi: 2 }),
    ])
    expect(picked?.imo).toBe(9350044)
  })

  it('returns null when non-exact candidates are ambiguous', () => {
    const picked = pickBestVesselMatch('MAERSK', [
      m({ name: 'MAERSK ALFA', mmsi: 1 }),
      m({ name: 'MAERSK BETA', mmsi: 2 }),
    ])
    expect(picked).toBeNull()
  })

  it('commits to a single non-exact candidate', () => {
    const picked = pickBestVesselMatch('MAERSK ALFA', [m({ name: 'MAERSK ALFA ', mmsi: 7 })])
    expect(picked?.mmsi).toBe(7)
  })
})

describe('AisProvider.resolveVessel', () => {
  it('TC-TRACK-AIS-008: resolves by IMO first, without a name search', async () => {
    const getVessel = vi.fn(async () => vessel())
    const searchVesselByName = vi.fn(async () => [] as OctopusVesselMatch[])
    const p = new AisProvider({ em: emThatThrows, getVessel, searchVesselByName })

    const v = await p.resolveVessel({ imo: '9952696', name: 'ONE REASSURANCE' }, CFG)
    expect(v?.imo).toBe(9952696)
    expect(getVessel).toHaveBeenCalledWith(9952696, CFG)
    expect(searchVesselByName).not.toHaveBeenCalled()
  })

  it('falls back to MMSI when IMO is absent', async () => {
    const getVessel = vi.fn(async () => vessel({ imo: null }))
    const p = new AisProvider({ em: emThatThrows, getVessel })
    await p.resolveVessel({ mmsi: 563296100 }, CFG)
    expect(getVessel).toHaveBeenCalledWith(563296100, CFG)
  })

  it('falls back to a name search → best match → getVessel by id', async () => {
    const getVessel = vi.fn(async (id: number) => (id === 9350044 ? vessel({ imo: 9350044, name: 'APL CALIFORNIA' }) : null))
    const searchVesselByName = vi.fn(async () => [
      { imo: 9350044, mmsi: 2, name: 'APL CALIFORNIA', shipType: 'Container' },
    ])
    const p = new AisProvider({ em: emThatThrows, getVessel, searchVesselByName })

    const v = await p.resolveVessel({ name: 'APL CALIFORNIA' }, CFG)
    expect(v?.imo).toBe(9350044)
    expect(searchVesselByName).toHaveBeenCalledWith('APL CALIFORNIA', CFG)
    expect(getVessel).toHaveBeenCalledWith(9350044, CFG)
  })

  it('returns null when no identity resolves (small feeder absent from AIS)', async () => {
    const getVessel = vi.fn(async () => null)
    const searchVesselByName = vi.fn(async () => [] as OctopusVesselMatch[])
    const p = new AisProvider({ em: emThatThrows, getVessel, searchVesselByName })
    expect(await p.resolveVessel({ name: 'RONG YI 28' }, CFG)).toBeNull()
  })

  it('ignores a blank/zero IMO and moves on to the name', async () => {
    const getVessel = vi.fn(async (id: number) => (id === 9350044 ? vessel({ imo: 9350044 }) : null))
    const searchVesselByName = vi.fn(async () => [
      { imo: 9350044, mmsi: null, name: 'APL CALIFORNIA', shipType: null },
    ])
    const p = new AisProvider({ em: emThatThrows, getVessel, searchVesselByName })
    const v = await p.resolveVessel({ imo: '0', name: 'APL CALIFORNIA' }, CFG)
    expect(v?.imo).toBe(9350044)
    // '0' is not a valid id → getVessel only called for the resolved match
    expect(getVessel).toHaveBeenCalledTimes(1)
    expect(getVessel).toHaveBeenCalledWith(9350044, CFG)
  })
})

describe('AisProvider.fetchVesselEvents', () => {
  const job = (over: Record<string, unknown> = {}) =>
    ({ vesselImo: '9952696', vesselMmsi: null, vesselName: 'ONE REASSURANCE', ...over }) as any

  it('TC-TRACK-AIS-009: maps a fresh fix to one status-neutral VESSEL_POSITION event', async () => {
    const getVessel = vi.fn(async () =>
      vessel({ latitude: 1.24, longitude: 103.7, positionAt: '2026-12-11T09:00:00Z', heading: 225, destinationLocode: 'PTSIE' }),
    )
    const p = new AisProvider({ em: emThatThrows, getVessel })
    const result = await p.fetchVesselEvents(job(), CFG)

    expect(result.vesselImo).toBe('9952696')
    expect(result.events).toHaveLength(1)
    const ev = result.events[0]
    expect(ev.source).toBe('ais')
    expect(ev.eventCode).toBe('VESSEL_POSITION')
    expect(ev.eventType).toBe('TRANSPORT')
    expect(ev.eventClassifierCode).toBe('ACT')
    expect(ev.latitude).toBeCloseTo(1.24)
    expect(ev.vesselImo).toBe('9952696')
    expect(ev.sourceEventId).toBe('ais:9952696:2026-12-11T09:00:00Z')
    // AIS metadata (incl. ETA groundwork) rides on extra, not a timestamp (write-gate pending)
    expect((result.extra as any).ais.destinationLocode).toBe('PTSIE')
  })

  it('emits no event when there is no fresh position (identity still returned)', async () => {
    const getVessel = vi.fn(async () => vessel({ latitude: null, longitude: null, positionAt: null }))
    const p = new AisProvider({ em: emThatThrows, getVessel })
    const result = await p.fetchVesselEvents(job(), CFG)
    expect(result.events).toHaveLength(0)
    expect(result.vesselName).toBe('ONE REASSURANCE')
  })

  it('returns no events (not an error) when the vessel cannot be resolved', async () => {
    const getVessel = vi.fn(async () => null)
    const searchVesselByName = vi.fn(async () => [])
    const p = new AisProvider({ em: emThatThrows, getVessel, searchVesselByName })
    const result = await p.fetchVesselEvents(job({ vesselImo: null, vesselName: 'RONG YI 28' }), CFG)
    expect(result.events).toHaveLength(0)
    expect(result.vesselName).toBe('RONG YI 28')
  })
})
