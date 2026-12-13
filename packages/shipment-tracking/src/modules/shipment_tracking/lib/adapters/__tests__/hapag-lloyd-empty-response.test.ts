import { afterEach, describe, expect, it, vi } from 'vitest'
import { HapagLloydAdapter } from '../hapag-lloyd'
import { CarrierReferenceNotFoundError } from '../../carrier-adapter'

/**
 * Hapag-Lloyd answers a reference it does not know with a success status and an
 * EMPTY body. Reading that as JSON threw "Unexpected end of JSON input", which the
 * poll loop treated as a transport fault: the job kept the opaque error, burned its
 * retry budget and ended 'failed'. An empty body is "the carrier does not know this
 * number" — the same signal MSC gives with a 404.
 */

const auth = { client_id: 'id', client_secret: 'secret' }
const input = { referenceType: 'bol' as const, referenceValue: 'HLCUXXX0000000001', authConfig: auth }

function respond(status: number, body: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status, headers: { 'content-type': 'application/json' } })),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Hapag-Lloyd adapter — empty response', () => {
  it('an empty 200 body is "reference not found", not a JSON error', async () => {
    respond(200, '')
    const error = await new HapagLloydAdapter().fetchEvents(input).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CarrierReferenceNotFoundError)
    expect((error as CarrierReferenceNotFoundError).carrierCode).toBe('hapag-lloyd')
    expect((error as CarrierReferenceNotFoundError).referenceValue).toBe('HLCUXXX0000000001')
  })

  it('a whitespace-only body is treated the same way', async () => {
    respond(200, '  \n')
    await expect(new HapagLloydAdapter().fetchEvents(input)).rejects.toBeInstanceOf(CarrierReferenceNotFoundError)
  })

  it('an empty JSON list is a known reference with nothing new (success, no events)', async () => {
    respond(200, '[]')
    const result = await new HapagLloydAdapter().fetchEvents(input)
    expect(result.events).toEqual([])
  })

  it('events in the body are still parsed', async () => {
    respond(
      200,
      JSON.stringify([
        {
          eventType: 'EQUIPMENT',
          equipmentEventTypeCode: 'GTIN',
          eventClassifierCode: 'ACT',
          emptyIndicatorCode: 'LADEN',
          eventDateTime: '2026-12-01T13:17:00Z',
          equipmentReference: 'CONT0000001',
          eventLocation: { UNLocationCode: 'XXDEP' },
        },
      ]),
    )
    const result = await new HapagLloydAdapter().fetchEvents(input)
    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({ eventCode: 'GTIN', equipmentReference: 'CONT0000001' })
  })

  it('a body that is not JSON is still an ordinary error (not "reference not found")', async () => {
    respond(200, '<html>gateway</html>')
    const error = await new HapagLloydAdapter().fetchEvents(input).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(CarrierReferenceNotFoundError)
  })
})
