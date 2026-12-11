import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TrackingService } from '../services/trackingService'
import { DockflowAdapter } from '../lib/adapters/dockflow'

const { findOneWithDecryption } = vi.hoisted(() => ({ findOneWithDecryption: vi.fn() }))
vi.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findOneWithDecryption: (...args: unknown[]) => findOneWithDecryption(...args),
}))

const scope = {
  tenantId: '00000000-0000-0000-0000-000000000001',
  organizationId: '00000000-0000-0000-0000-000000000002',
}

const dockflowConfig = {
  carrierCode: 'dockflow',
  apiEndpoint: 'https://uat.dockflow.com/v3',
  authConfig: { api_key: 'uat_acme_secret' },
  rateLimitRequests: 60,
  rateLimitWindowSeconds: 60,
}

const UPSTREAM_RECORD = {
  tradeflow_reference: 'om-container-MSKU1234565',
  events: [
    {
      eventID: '5d1c9a6e-0b7f-5c4e-9f3a-2a8e1c0d4b11',
      eventCreatedDateTime: '2026-10-20T08:00:00+00:00',
      eventType: 'EQUIPMENT',
      eventClassifierCode: 'ACT',
      eventDateTime: '2026-10-19T14:30:00+00:00',
      equipmentEventTypeCode: 'LOAD',
      equipmentReference: 'MSKU1234565',
      ISOEquipmentCode: '45G1',
      emptyIndicatorCode: 'LADEN',
      eventLocation: { locationName: 'Antwerp', UNLocationCode: 'BEANR' },
      transportCall: {
        transportCallID: '0f6b2d1e-7d0c-5a49-8c1f-6e2b9a3d7c55',
        exportVoyageNumber: '442W',
        UNLocationCode: 'BEANR',
        facilityTypeCode: 'POTE',
        modeOfTransport: 'VESSEL',
        vessel: { vesselIMONumber: '9839131', vesselName: 'MAERSK EXAMPLE' },
      },
    },
  ],
}

function createMockEm() {
  let counter = 0
  const jobs = new Map<string, any>()
  const shipments = new Map<string, any>()
  const events = new Map<string, any>()
  const nameOf = (Entity: any) => (typeof Entity === 'function' ? Entity.name : Entity?.name)

  const em: any = {
    findOne: vi.fn(async (Entity: any, filter: any, options?: any) => {
      if (nameOf(Entity) !== 'TrackingJob') return null
      const job = jobs.get(filter.id)
      if (job && options?.populate) {
        job.shipments.set([...shipments.values()].filter((s) => s.trackingJob?.id === job.id))
      }
      return job ?? null
    }),
    find: vi.fn(async (Entity: any, filter: any) => {
      if (nameOf(Entity) === 'TrackingEvent') {
        let list = [...events.values()].filter((e) => e.trackingJob?.id === filter.trackingJob?.id)
        if (filter.sourceEventId?.$in) list = list.filter((e) => filter.sourceEventId.$in.includes(e.sourceEventId))
        return list
      }
      if (nameOf(Entity) === 'Shipment') {
        return [...shipments.values()].filter((s) => s.trackingJob?.id === filter.trackingJob?.id && s.deletedAt == null)
      }
      return []
    }),
    create: vi.fn((Entity: any, data: any) => {
      const id = data.id ?? `mock-${counter++}`
      const entity: any = { ...data, id, createdAt: new Date(), updatedAt: new Date() }
      if (nameOf(Entity) === 'Shipment') shipments.set(id, entity)
      if (nameOf(Entity) === 'TrackingEvent') events.set(id, entity)
      return entity
    }),
    persist: vi.fn(),
    flush: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn(),
  }
  return { em, jobs, shipments }
}

function makeService(provider: 'carrier' | 'dockflow') {
  const dockflowAdapter = new DockflowAdapter()
  const maerskAdapter = { carrierCode: 'maersk', fetchEvents: vi.fn().mockResolvedValue({ events: [] }) }
  const adapters: Record<string, unknown> = { dockflow: dockflowAdapter, maersk: maerskAdapter }
  const registry = { get: vi.fn((code: string) => adapters[code]), has: (code: string) => code in adapters }
  const { em, jobs, shipments } = createMockEm()

  const service = new TrackingService({
    em: () => em,
    eventBus: { emit: vi.fn().mockResolvedValue(undefined), on: vi.fn() } as any,
    carrierRegistry: registry as any,
    aisProvider: { resolveConfig: async () => null, fetchVesselEvents: vi.fn() } as any,
    cacheService: { get: vi.fn().mockResolvedValue(null), set: vi.fn(), del: vi.fn(), incr: vi.fn() } as any,
    webhookService: { dispatchEvent: vi.fn(), dispatchWithRetry: vi.fn(), buildFullShipmentPayload: vi.fn() } as any,
    shipsGoProvider: {} as any,
  })

  const job: any = {
    id: 'job-dockflow',
    ...scope,
    provider,
    mode: 'ocean',
    carrierCode: 'maersk',
    referenceType: 'container',
    referenceValue: 'MSKU1234565',
    originUnlocode: null,
    destinationUnlocode: 'USNYC',
    status: 'active',
    retryCount: 0,
    errorHistory: [],
    nextPollAt: new Date(),
    shipments: { set: vi.fn(), getItems: () => [] },
    events: { set: vi.fn(), getItems: () => [] },
    deletedAt: null,
  }
  jobs.set(job.id, job)
  return { service, job, registry, maerskAdapter, shipments }
}

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  findOneWithDecryption.mockReset()
  findOneWithDecryption.mockImplementation(async (_em: unknown, Entity: any, where: any) =>
    Entity?.name === 'CarrierConfig' && where?.carrierCode === 'dockflow' ? dockflowConfig : null,
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('pollTrackingJob — Dockflow provider', () => {
  it('polls a job of any carrier through the Dockflow adapter and its config', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [UPSTREAM_RECORD], next_cursor: null }), { status: 200 }),
    )
    const { service, job, registry, maerskAdapter, shipments } = makeService('dockflow')

    await service.pollTrackingJob(job.id)

    expect(registry.get).toHaveBeenCalledWith('dockflow')
    expect(maerskAdapter.fetchEvents).not.toHaveBeenCalled()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(
      'https://uat.dockflow.com/v3/upstream?format=dcsa-tnt-2.2&tradeflow=om-container-MSKU1234565&fields=events',
    )
    expect(init.headers.Authorization).toBe('Bearer uat_acme_secret')
    const created = [...shipments.values()].filter((s) => s.trackingJob?.id === job.id)
    expect(created.map((s) => s.containerNumber)).toEqual(['MSKU1234565'])
    expect(job.status).toBe('active')
  })

  it('leaves a carrier job on its own adapter', async () => {
    const { service, job, maerskAdapter } = makeService('carrier')

    await service.pollTrackingJob(job.id)

    expect(maerskAdapter.fetchEvents).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
