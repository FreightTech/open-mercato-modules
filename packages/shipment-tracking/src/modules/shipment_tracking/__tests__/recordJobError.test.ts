import { describe, it, expect, vi } from 'vitest'
import { TrackingService } from '../services/trackingService'
import { CarrierRequestError } from '../lib/retry-policy'

/**
 * TC-TRACK-RETRY-003/004/005 (shipment) — the carrier-poll equivalent of the
 * terminal recordJobError tests. recordJobError is private and the only deps it
 * touches are the passed `em` (flush) and `deps.eventBus` (on the failed branch),
 * so the rest of TrackingServiceDeps is stubbed away.
 */
function makeService() {
  const emitted: Array<{ ev: string; payload: Record<string, unknown> }> = []
  const em = { flush: vi.fn(async () => {}) } as never
  const eventBus = { emit: vi.fn(async (ev: string, payload: Record<string, unknown>) => { emitted.push({ ev, payload }) }) }
  const service = new TrackingService({
    em: () => em,
    eventBus: eventBus as never,
    carrierRegistry: {} as never,
    shipsGoProvider: {} as never,
    cacheService: {} as never,
    webhookService: {} as never,
  })
  const call = (job: Record<string, unknown>, err: unknown) =>
    (service as unknown as { recordJobError: (em: unknown, job: unknown, err: unknown) => Promise<void> })
      .recordJobError(em, job, err)
  return { call, em, eventBus, emitted }
}

function job(over: Record<string, unknown> = {}): Record<string, any> {
  return { id: 'job-1', carrierCode: 'maersk', tenantId: 't', organizationId: 'o', status: 'active', retryCount: 0, errorHistory: [], ...over }
}

describe('shipment recordJobError', () => {
  // TC-TRACK-RETRY-003
  it('TC-TRACK-RETRY-003: a transient carrier 5xx backs off and never fails the job', async () => {
    const { call, eventBus } = makeService()
    const j = job({ retryCount: 9 })
    const before = Date.now()
    await call(j, new CarrierRequestError('Carrier request failed (503)', { httpStatus: 503 }))

    expect(j.retryCount).toBe(10) // crossed the threshold…
    expect(j.status).toBe('active') // …but transient must not fail it
    expect((j.nextPollAt as Date).getTime()).toBeGreaterThan(before)
    // no .failed event on a transient error
    expect(eventBus.emit).not.toHaveBeenCalled()

    // even deep into a long outage it stays active
    const deep = job({ retryCount: 40 })
    await call(deep, new Error('fetch failed: ETIMEDOUT'))
    expect(deep.status).toBe('active')
  })

  // TC-TRACK-RETRY-004
  it('TC-TRACK-RETRY-004: a permanent carrier fault at the ceiling flips to failed and emits .failed', async () => {
    const { call, eventBus } = makeService()
    const j = job({ retryCount: 9 })
    await call(j, new CarrierRequestError('Carrier request failed (404)', { httpStatus: 404 }))

    expect(j.retryCount).toBe(10)
    expect(j.status).toBe('failed')
    expect(eventBus.emit).toHaveBeenCalledWith(
      'shipment_tracking.tracking_job.failed',
      expect.objectContaining({ id: 'job-1', retryCount: 10 }),
    )

    // below the threshold a permanent error still only counts, stays active
    const j2 = job({ retryCount: 2 })
    await call(j2, new CarrierRequestError('Carrier request failed (400)', { httpStatus: 400 }))
    expect(j2.status).toBe('active')
    expect(j2.retryCount).toBe(3)
  })

  // TC-TRACK-RETRY-005
  it('TC-TRACK-RETRY-005: records the error and stamps lastPollAt', async () => {
    const { call } = makeService()
    const j = job()
    await call(j, new CarrierRequestError('Carrier request failed (502)', { httpStatus: 502 }))
    expect(j.errorHistory.at(-1)).toMatchObject({ message: 'Carrier request failed (502)' })
    expect(typeof (j.errorHistory.at(-1) as { date: string }).date).toBe('string')
    expect(j.lastPollAt).toBeInstanceOf(Date)
  })
})
