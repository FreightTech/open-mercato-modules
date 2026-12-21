import { vi } from 'vitest'
import { TrackingService } from '../services/trackingService'
import { parseDcsaEvents } from '../lib/dcsa-event-parser'
import type { CarrierFetchedEvent } from '../lib/carrier-adapter'

/**
 * Service-level test for the auto-stop: a carrier poll must stop a tracking job
 * (status → 'completed') once EVERY tracked container has been returned empty
 * (an actual empty gate-in) — or delivered (COSCO), or stale after destination
 * arrival — and must keep polling while any container is still out.
 * Multi-container jobs (BoL / Booking) are the crux.
 *
 * Uses a trimmed in-memory EntityManager mock (modelled on
 * trackingService.integration.test.ts) so the real pollTrackingJob → sync →
 * derive → stopJobInline path runs end to end.
 */

const scope = {
  tenantId: '00000000-0000-0000-0000-000000000001',
  organizationId: '00000000-0000-0000-0000-000000000002',
}

const DEST = 'PLGDN'

type RawEvent = Record<string, unknown>

function rawEquipmentEvent(
  container: string,
  code: 'GTIN' | 'LOAD' | 'GTOT' | 'DLVR' | 'DISC' | 'STUF',
  empty: 'EMPTY' | 'LADEN' | null,
  classifier: 'ACT' | 'EST' | 'PLN' = 'ACT',
  eventDateTime = '2026-06-01T10:00:00Z',
  location = DEST,
): RawEvent {
  const event: RawEvent = {
    eventType: 'EQUIPMENT',
    equipmentEventTypeCode: code,
    eventId: `evt-${container}-${code}-${empty ?? 'NA'}-${eventDateTime}-${location}`,
    eventDateTime,
    eventClassifierCode: classifier,
    equipmentReference: container,
    eventLocation: { unLocationCode: location, locationName: location },
  }
  if (empty) event.emptyIndicatorCode = empty
  return event
}

/** An ISO timestamp `daysAgo` days before now (for the time-based backup). */
function daysAgoIso(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString()
}

function createMockEm() {
  let counter = 0
  const jobs = new Map<string, any>()
  const shipments = new Map<string, any>()
  const events = new Map<string, any>()

  const em: any = {
    findOne: vi.fn(async (Entity: any, filter: any, options?: any) => {
      const name = typeof Entity === 'function' ? Entity.name : Entity?.name
      if (name === 'TrackingJob') {
        const job = jobs.get(filter.id)
        if (job && options?.populate) {
          job.shipments.set([...shipments.values()].filter((s) => s.trackingJob?.id === job.id))
        }
        return job ?? null
      }
      // CarrierConfig / BicConfig / LocationOverride → not configured in this test
      return null
    }),
    find: vi.fn(async (Entity: any, filter: any, options?: any) => {
      const name = typeof Entity === 'function' ? Entity.name : Entity?.name
      if (name === 'TrackingEvent') {
        let list = [...events.values()].filter((e) => e.trackingJob?.id === filter.trackingJob?.id)
        if (filter.sourceEventId?.$in) {
          list = list.filter((e) => filter.sourceEventId.$in.includes(e.sourceEventId))
        }
        if (options?.orderBy?.eventDateTime === 'asc') {
          list = list.sort((a, b) => a.eventDateTime.getTime() - b.eventDateTime.getTime())
        }
        return list
      }
      if (name === 'Shipment') {
        return [...shipments.values()].filter(
          (s) => s.trackingJob?.id === filter.trackingJob?.id && s.deletedAt == null,
        )
      }
      return []
    }),
    create: vi.fn((Entity: any, data: any) => {
      const id = data.id ?? `mock-${counter++}`
      const entity: any = { ...data, id, createdAt: new Date(), updatedAt: new Date() }
      const name = typeof Entity === 'function' ? Entity.name : Entity?.name
      if (name === 'TrackingJob') {
        entity.shipments = { set: vi.fn(), getItems: () => [] }
        jobs.set(id, entity)
      } else if (name === 'Shipment') {
        shipments.set(id, entity)
      } else if (name === 'TrackingEvent') {
        events.set(id, entity)
      }
      return entity
    }),
    persist: vi.fn(),
    flush: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn(),
  }

  return { em, jobs, shipments, events }
}

function makeService(fetchedEvents: CarrierFetchedEvent[]) {
  const { em, jobs } = createMockEm()
  const emitted: Array<{ event: string; payload: any }> = []

  const adapter = {
    carrierCode: 'msc',
    supportedReferenceTypes: ['container', 'booking', 'bol'],
    fetchEvents: vi.fn().mockResolvedValue({ events: fetchedEvents, bookingNumber: 'BKG1' }),
    testConnection: vi.fn(),
  }

  const service = new TrackingService({
    em: () => em,
    eventBus: { emit: vi.fn((event: string, payload: any) => { emitted.push({ event, payload }); return Promise.resolve() }), on: vi.fn() } as any,
    carrierRegistry: { get: (code: string) => (code === 'msc' ? adapter : undefined) } as any,
    aisProvider: { resolveConfig: async () => null, fetchVesselEvents: vi.fn() } as any,
    cacheService: { get: vi.fn().mockResolvedValue(null), set: vi.fn(), del: vi.fn(), incr: vi.fn() } as any,
    webhookService: { dispatchEvent: vi.fn(), dispatchWithRetry: vi.fn(), buildFullShipmentPayload: vi.fn() } as any,
  })

  const job: any = {
    id: 'job-1',
    ...scope,
    carrierCode: 'msc',
    referenceType: 'bol',
    referenceValue: 'BOL123',
    originUnlocode: 'CNYTN',
    destinationUnlocode: DEST,
    status: 'active',
    retryCount: 0,
    nextPollAt: new Date(),
    shipments: { set: vi.fn(), getItems: () => [] },
    events: { set: vi.fn(), getItems: () => [] },
    deletedAt: null,
  }
  jobs.set(job.id, job)

  return { service, job, emitted }
}

describe('empty-return auto-stop (pollTrackingJob)', () => {
  /** Discharged laden at the destination 10 days ago (inside the 30-day backup), returned empty 4 days later. */
  const backEmpty = (container: string): RawEvent[] => [
    rawEquipmentEvent(container, 'DISC', 'LADEN', 'ACT', daysAgoIso(10)),
    rawEquipmentEvent(container, 'GTIN', 'EMPTY', 'ACT', daysAgoIso(6)),
  ]

  it('stops the job once all containers are returned empty', async () => {
    const events = parseDcsaEvents([...backEmpty('CONT0000001'), ...backEmpty('CONT0000002')], 'MSC')
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('completed')
    expect(job.nextPollAt).toBeNull()
    const completed = emitted.filter((e) => e.event === 'shipment_tracking.tracking_job.completed')
    expect(completed).toHaveLength(1)
    expect(completed[0].payload).toMatchObject({ id: job.id, tenantId: scope.tenantId, organizationId: scope.organizationId })
  })

  it('keeps polling while one container is not yet returned empty', async () => {
    const events = parseDcsaEvents(
      [...backEmpty('CONT0000001'), rawEquipmentEvent('CONT0000002', 'LOAD', 'LADEN')],
      'MSC',
    )
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('active')
    expect(emitted.some((e) => e.event === 'shipment_tracking.tracking_job.completed')).toBe(false)
  })

  it('stops a COSCO job once all containers are delivered (DLVR)', async () => {
    const events = parseDcsaEvents(
      [rawEquipmentEvent('CONT0000001', 'DLVR', null), rawEquipmentEvent('CONT0000002', 'DLVR', null)],
      'COSCO',
    )
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('completed')
    expect(job.nextPollAt).toBeNull()
    expect(emitted.filter((e) => e.event === 'shipment_tracking.tracking_job.completed')).toHaveLength(1)
  })

  // Export stuffed at the shipper's premises: the empty box is gated in EMPTY at the
  // stuffing place before it is packed. That is the start of the journey, not its end.
  it('does NOT stop an export on the empty gate-in at the stuffing place', async () => {
    const events = parseDcsaEvents(
      [
        rawEquipmentEvent('CONT0000001', 'GTOT', 'EMPTY', 'ACT', '2026-11-30T16:48:00Z', 'XXDEP'),
        rawEquipmentEvent('CONT0000001', 'GTIN', 'EMPTY', 'ACT', '2026-12-01T07:45:00Z', 'XXSTF'),
        rawEquipmentEvent('CONT0000001', 'STUF', 'LADEN', 'PLN', '2026-12-01T08:00:00Z', 'XXSTF'),
        rawEquipmentEvent('CONT0000001', 'GTIN', 'LADEN', 'ACT', '2026-12-01T13:17:00Z', 'XXDEP'),
        rawEquipmentEvent('CONT0000001', 'LOAD', 'LADEN', 'PLN', '2026-12-16T06:30:00Z', 'XXPOL'),
        rawEquipmentEvent('CONT0000001', 'DISC', 'LADEN', 'PLN', '2027-02-01T06:00:00Z', DEST),
      ],
      'Hapag-Lloyd',
    )
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('active')
    expect(emitted.some((e) => e.event === 'shipment_tracking.tracking_job.completed')).toBe(false)
  })

  it('does NOT stop a job whose empty box was only picked up and returned at origin', async () => {
    const events = parseDcsaEvents(
      [
        rawEquipmentEvent('CONT0000001', 'GTOT', 'EMPTY', 'ACT', '2026-10-15T13:01:00Z', 'XXPOL'),
        rawEquipmentEvent('CONT0000001', 'GTIN', 'EMPTY', 'ACT', '2026-10-20T11:54:00Z', 'XXPOL'),
      ],
      'MSC',
    )
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('active')
    expect(emitted.some((e) => e.event === 'shipment_tracking.tracking_job.completed')).toBe(false)
  })

  // The carrier sent no laden move for the box, only the vessel's actual arrival at the
  // job's destination; an empty return after that arrival still ends the journey.
  it('stops the job on an empty return after the vessel actually arrived at the destination', async () => {
    const arrival: RawEvent = {
      eventType: 'TRANSPORT',
      transportEventTypeCode: 'ARRI',
      eventId: 'evt-vessel-arri',
      eventDateTime: daysAgoIso(10),
      eventClassifierCode: 'ACT',
      transportCall: { UNLocationCode: DEST },
    }
    const events = parseDcsaEvents(
      [arrival, rawEquipmentEvent('CONT0000001', 'GTIN', 'EMPTY', 'ACT', daysAgoIso(6))],
      'MSC',
    )
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('completed')
    expect(emitted.filter((e) => e.event === 'shipment_tracking.tracking_job.completed')).toHaveLength(1)
  })

  it('does NOT stop a DCSA job on laden gate-out at destination (pickup, not empty return)', async () => {
    const events = parseDcsaEvents([rawEquipmentEvent('CONT0000001', 'GTOT', 'LADEN')], 'MSC')
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('active')
    expect(emitted.some((e) => e.event === 'shipment_tracking.tracking_job.completed')).toBe(false)
  })

  it('backup: stops a job that arrived at destination >30 days ago with no empty return', async () => {
    const events = parseDcsaEvents(
      [rawEquipmentEvent('CONT0000001', 'DISC', null, 'ACT', daysAgoIso(40))],
      'MSC',
    )
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('completed')
    expect(job.nextPollAt).toBeNull()
    expect(emitted.filter((e) => e.event === 'shipment_tracking.tracking_job.completed')).toHaveLength(1)
  })

  it('backup: keeps polling a recent destination arrival (<30 days) with no empty return', async () => {
    const events = parseDcsaEvents(
      [rawEquipmentEvent('CONT0000001', 'DISC', null, 'ACT', daysAgoIso(10))],
      'MSC',
    )
    const { service, job, emitted } = makeService(events)

    await service.pollTrackingJob(job.id)

    expect(job.status).toBe('active')
    expect(emitted.some((e) => e.event === 'shipment_tracking.tracking_job.completed')).toBe(false)
  })
})
