import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  getVessel,
  searchVesselByName,
  OctopusAuthError,
  OctopusRequestError,
  type OctopusClientConfig,
} from '../octopus-client'

const CFG: OctopusClientConfig = { baseUrl: 'https://octopus.example/api', apiKey: 'test-key' }

function stubFetch(status: number, body: unknown, capture?: { calls: Array<{ url: string; init?: RequestInit }> }) {
  const fn = vi.fn(async (url: unknown, init?: RequestInit) => {
    capture?.calls.push({ url: String(url), init })
    return {
      status,
      ok: status >= 200 && status < 300,
      json: async () => body,
    } as unknown as Response
  })
  ;(globalThis as unknown as { fetch: typeof fetch }).fetch = fn as unknown as typeof fetch
  return fn
}

afterEach(() => {
  vi.restoreAllMocks()
  // @ts-expect-error — reset between tests
  delete (globalThis as { fetch?: unknown }).fetch
})

describe('octopus-client', () => {
  it('TC-TRACK-AIS-001: maps /vessel/:id to typed vessel fields, with bearer auth', () => {
    const cap = { calls: [] as Array<{ url: string; init?: RequestInit }> }
    stubFetch(200, {
      vessel: {
        imo: 9952696,
        mmsi: 563296100,
        name: 'ONE REASSURANCE',
        callsign: 'VRVH5',
        shipType: 'Container',
        status: 'IN_PORT',
        lastPosition: { lat: 1.24, lng: 103.7 },
        lastHeading: 225,
        lastDestination: 'SGSIN',
        lastDestinationPort: { locode: 'PTSIE' },
      },
    }, cap)

    return getVessel(9952696, CFG).then((v) => {
      expect(v).not.toBeNull()
      expect(v!.imo).toBe(9952696)
      expect(v!.mmsi).toBe(563296100)
      expect(v!.name).toBe('ONE REASSURANCE')
      expect(v!.callSign).toBe('VRVH5')
      expect(v!.latitude).toBeCloseTo(1.24)
      expect(v!.longitude).toBeCloseTo(103.7)
      expect(v!.heading).toBe(225)
      expect(v!.destinationLocode).toBe('PTSIE')
      // bearer header + id in the path
      expect(cap.calls[0].url).toBe('https://octopus.example/api/vessel/9952696')
      const headers = cap.calls[0].init?.headers as Record<string, string>
      expect(headers.Authorization).toBe('Bearer test-key')
    })
  })

  it('returns null on 404 (unknown vessel)', async () => {
    stubFetch(404, { error: 'Vessel not found' })
    expect(await getVessel(1, CFG)).toBeNull()
  })

  it('TC-TRACK-AIS-002: 401 throws OctopusAuthError (account-level)', async () => {
    stubFetch(401, { error: 'unauthorized' })
    await expect(getVessel(9952696, CFG)).rejects.toBeInstanceOf(OctopusAuthError)
  })

  it('other non-2xx throws OctopusRequestError carrying the status', async () => {
    stubFetch(500, { error: 'boom' })
    await expect(getVessel(9952696, CFG)).rejects.toMatchObject({ status: 500 })
    await expect(getVessel(9952696, CFG)).rejects.toBeInstanceOf(OctopusRequestError)
  })

  it('searchVesselByName maps rows and URL-encodes the query', async () => {
    const cap = { calls: [] as Array<{ url: string; init?: RequestInit }> }
    stubFetch(200, [
      { imo: 9350044, mmsi: 248712000, name: 'APL CALIFORNIA', shipType: 'Container' },
      { imo: null, mmsi: 413856824, name: '', shipType: 'Cargo' }, // dropped (no name)
    ], cap)

    const rows = await searchVesselByName('APL CALIFORNIA', CFG)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ imo: 9350044, mmsi: 248712000, name: 'APL CALIFORNIA' })
    expect(cap.calls[0].url).toBe('https://octopus.example/api/vessels/search?q=APL%20CALIFORNIA')
  })

  it('searchVesselByName accepts a { vessels: [...] } envelope', async () => {
    stubFetch(200, { vessels: [{ imo: 1, mmsi: 2, name: 'X', shipType: null }] })
    const rows = await searchVesselByName('X', CFG)
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe('X')
  })

  it('empty/blank name short-circuits without a request', async () => {
    const fn = stubFetch(200, [])
    expect(await searchVesselByName('   ', CFG)).toEqual([])
    expect(fn).not.toHaveBeenCalled()
  })
})
