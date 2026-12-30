import { describe, it, expect, vi, afterEach } from 'vitest'
import { CoscoAdapter, OoclAdapter } from '../lib/adapters/cosco'
import { registerAllAdapters } from '../lib/adapters'
import { CarrierRegistryService } from '../services/carrierRegistry'
import { CarrierPermissionDeniedError } from '../lib/carrier-adapter'

/**
 * GEPARD-2153 — OOCL as its own carrier on CargoSmart's API.
 *
 * The answers below follow the CargoSmart shape COSCO already uses in production; numbers are made up. No OOCL answer
 * has been seen yet (it needs OOCL's own key), so these prove the wiring, not OOCL's real data.
 */

const auth = { app_key: 'k', customer_id: 'c' }

const event = (code: string, mode: string, gmt: string, loc: string, city: string, unlocode: string) => ({
  mode,
  CSEvent: { CSEventCode: code },
  eventDescription: code,
  eventDT: { GMT: { text: gmt }, locDT: { text: loc } },
  location: { cityDetails: { city, locationCode: { UNLocationCode: unlocode } }, CSStandardCity: { CSCountryCode: unlocode.slice(0, 2) } },
})

const ANSWER = {
  // CargoSmart sends the content as a JSON string.
  shipmentContent: JSON.stringify({
    containerDetail: [
      {
        containerNumber: { containerNumber: 'OOLU123456', containerCheckDigit: '7' },
        route: {
          shipmentLeg: [
            {
              legSeq: 1,
              POL: { port: { portName: 'Ningbo' } },
              POD: { port: { portName: 'Gdansk' } },
              SVVD: { loading: { vesselName: 'TEST VESSEL', lloydsNumber: '9000001', voyage: '001W' } },
            },
          ],
        },
        event: [
          event('CS070', 'Vessel', '2026-12-01T04:00:00Z', '2026-12-01T12:00:00Z', 'Ningbo', 'CNNGB'),
          event('CS277', 'Vessel', '2027-01-10T05:00:00Z', '2027-01-10T06:00:00Z', 'Gdansk', 'PLGDN'),
        ],
      },
    ],
  }),
}

const answerWith = (body: unknown, status = 200) => {
  const fetchMock = vi.fn(async () => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }))
  vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)
  return fetchMock
}
const ask = (adapter: CoscoAdapter, referenceType: 'booking' | 'bol' | 'container' = 'booking', referenceValue = '2300000001') =>
  adapter.fetchEvents({ referenceType, referenceValue, authConfig: auth })

afterEach(() => vi.unstubAllGlobals())

describe('OOCL carrier (GEPARD-2153)', () => {
  it('TC-TRACK-OOCL-010: the registry has oocl next to cosco, each its own adapter', () => {
    const registry = new CarrierRegistryService()
    registerAllAdapters(registry)
    expect(registry.get('oocl')).toBeInstanceOf(OoclAdapter)
    expect(registry.get('cosco')).not.toBeInstanceOf(OoclAdapter)
    expect(registry.get('cosco')?.carrierCode).toBe('cosco')
  })

  it('TC-TRACK-OOCL-011: COSCO still asks its own endpoint with COSU', async () => {
    const fetchMock = answerWith(ANSWER)
    await ask(new CoscoAdapter())
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://apis.cargosmart.com/openapi/cs2/ctvc/COSU')
    expect(JSON.parse(String(init.body)).scacCode).toBe('COSU')
  })

  it.each([
    ['booking', 'bookingNumber', '2300000001'],
    ['bol', 'billOfLadingNumber', 'OOLU2300000001'],
    ['container', 'cntrNumber', 'OOLU1234567'],
  ] as const)('TC-TRACK-OOCL-012: a %s is asked as %s, unchanged', async (type, field, value) => {
    const fetchMock = answerWith(ANSWER)
    await ask(new OoclAdapter(), type, value)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual({ [field]: value, scacCode: 'OOLU', customerID: 'c' })
  })

  it('TC-TRACK-OOCL-013: departure and expected arrival come with time zone, port, vessel and container', async () => {
    answerWith(ANSWER)
    const { events } = await ask(new OoclAdapter())
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({
      eventCode: 'DEPA', eventClassifierCode: 'ACT', eventDateTime: new Date('2026-12-01T04:00:00Z'), eventDateTimeOffset: '+08:00',
      locationUnlocode: 'CNNGB', vesselName: 'TEST VESSEL', vesselImo: '9000001', voyageNumber: '001W', equipmentReference: 'OOLU1234567',
    })
    expect(events[1]).toMatchObject({
      eventCode: 'ARRI', eventClassifierCode: 'EST', eventDateTime: new Date('2027-01-10T05:00:00Z'), eventDateTimeOffset: '+01:00', locationUnlocode: 'PLGDN',
    })
  })

  it('TC-TRACK-OOCL-014: event ids carry the carrier; the COSCO ids already stored do not change', async () => {
    answerWith(ANSWER)
    const stamp = Date.parse('2026-12-01T04:00:00Z')
    expect((await ask(new OoclAdapter())).events[0].sourceEventId).toBe(`oocl-CS070-Ningbo-${stamp}`)
    expect((await ask(new CoscoAdapter())).events[0].sourceEventId).toBe(`cosco-CS070-Ningbo-${stamp}`)
  })

  it('TC-TRACK-OOCL-015: no permission pauses the job as oocl, and the message names OOCL', async () => {
    answerWith({ errors: [{ errorCode: 'EWS404', errorDescription: 'User does not have permission to access.' }] })
    const err = await ask(new OoclAdapter()).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CarrierPermissionDeniedError)
    expect(err).toMatchObject({ carrierCode: 'oocl', message: 'OOCL API error: User does not have permission to access.' })
  })

  it('TC-TRACK-OOCL-016: other errors name OOCL and stay retryable; COSCO keeps its text', async () => {
    const body = { errors: [{ errorCode: 'EWS999', errorDescription: 'Problem' }] }
    answerWith(body)
    const err = await ask(new OoclAdapter()).catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(CarrierPermissionDeniedError)
    expect((err as Error).message).toBe('OOCL API error: Problem')
    await expect(ask(new CoscoAdapter())).rejects.toThrow('Cosco API error: Problem')
    answerWith({ shipmentContent: 'not json' })
    await expect(ask(new OoclAdapter())).rejects.toThrow('Failed to parse OOCL shipmentContent')
    answerWith({}, 401)
    await expect(ask(new OoclAdapter())).rejects.toThrow('OOCL API error (401)')
  })

  it('TC-TRACK-OOCL-017: without a key nothing is sent', async () => {
    const fetchMock = answerWith(ANSWER)
    await expect(new OoclAdapter().fetchEvents({ referenceType: 'booking', referenceValue: '1', authConfig: null })).rejects.toThrow('requires app_key and customer_id')
    expect((await new OoclAdapter().testConnection({ authConfig: {} })).success).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
