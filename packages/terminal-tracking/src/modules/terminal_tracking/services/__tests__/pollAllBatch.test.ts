import { describe, it, expect, vi, beforeEach } from 'vitest'

const { checkRateLimit, findOneWithDecryption } = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  findOneWithDecryption: vi.fn(),
}))
vi.mock('../../lib/rate-limiter', () => ({ checkRateLimit }))
vi.mock('@open-mercato/shared/lib/encryption/find', () => ({ findOneWithDecryption }))

import { TerminalTrackingService } from '../terminalTrackingService'
import { TerminalRequestError } from '../../lib/retry-policy'

const CONFIG = {
  terminalCode: 'bct',
  adapterType: 'n4',
  displayName: 'Baltic Hub',
  baseUrl: 'https://api2.baltichub.com/V1/',
  endpoints: { unit: '/unit', vessel: '/VESSEL' },
  authType: 'oauth2_password',
  tokenUrl: null,
  scope: null,
  clientId: null,
  authConfig: null,
  rateLimitRequests: 200,
  rateLimitWindowSeconds: 60,
  unlocode: 'PLGDN',
  smdgCodes: ['GDNBCT'],
  bicCodes: [],
  vesselCacheTtlSeconds: null,
}

// Three containers at one terminal; c1 and c2 share vessel visit A, c3 on B.
const VISIT_BY_CONTAINER: Record<string, string> = {
  C1: '26AAAA001',
  C2: '26AAAA001',
  C3: '26BBBB002',
}

function jobs() {
  return ['C1', 'C2', 'C3'].map((cn, i) => ({
    id: `job-${i + 1}`,
    organizationId: 'org-1',
    tenantId: 'ten-1',
    terminalCode: 'bct',
    containerNumber: cn,
    schedule: null,
    status: 'active',
  }))
}

function makeHarness() {
  const fetchEventsBatch = vi.fn(async ({ containerNumbers }: { containerNumbers: string[] }) => ({
    events: containerNumbers.map((cn) => ({
      source: 'terminal',
      sourceEventId: `bct:${cn}:DEPA`,
      eventType: 'EQUIPMENT',
      eventCode: 'DISC',
      eventClassifierCode: 'ACT',
      eventDateTime: new Date('2026-06-03T01:58:00Z'),
      containerNumber: cn,
      ufvGkey: cn,
      visitRefIn: VISIT_BY_CONTAINER[cn],
      visitRefOut: 'GEN_TRUCK',
      rawData: { Category: 'Import' }, // import leg → vessel on I/B
    })),
  }))
  const fetchVesselVisit = vi.fn(async ({ visitRef }: { visitRef: string }) => ({
    visitRef,
    vesselName: `VESSEL ${visitRef}`,
    ibVoyage: '623N',
    obVoyage: '625S',
    line: 'MAE',
    phase: 'Inbound',
    eta: new Date('2026-06-14T10:00:00Z'),
    etd: null,
    ata: null,
    atd: null,
    beginReceive: null,
    dryCutoff: null,
    rawData: null,
  }))
  const adapter = {
    adapterType: 'n4',
    defaultEndpoints: { unit: '/unit', vessel: '/VESSEL' },
    fetchEvents: vi.fn(),
    fetchEventsBatch,
    fetchVesselVisit,
    testConnection: vi.fn(),
  }

  const em = {
    fork() {
      return this
    },
    async find(_entity: any, where: any) {
      if (where && 'status' in where) return jobs() // due jobs
      return [] // vessel cache miss + no existing events
    },
    create(_entity: any, data: any) {
      return { ...data }
    },
    async flush() {},
  }

  const eventBus = { emit: vi.fn(async () => {}) }
  const service = new TerminalTrackingService({
    em: () => em as never,
    eventBus: eventBus as never,
    terminalRegistry: { get: () => adapter } as never,
    cacheService: { get: async () => null, set: async () => {} } as never,
  })
  return { service, adapter, fetchEventsBatch, fetchVesselVisit, eventBus }
}

beforeEach(() => {
  vi.clearAllMocks()
  checkRateLimit.mockResolvedValue({ allowed: true })
  findOneWithDecryption.mockResolvedValue({ ...CONFIG })
})

describe('pollAllActiveJobs batching', () => {
  it('fetches all containers in one /unit call and resolves each vessel once', async () => {
    const { service, fetchEventsBatch, fetchVesselVisit, eventBus } = makeHarness()

    const res = await service.pollAllActiveJobs('ten-1')

    // One batched /unit call for all three containers.
    expect(fetchEventsBatch).toHaveBeenCalledTimes(1)
    expect(fetchEventsBatch.mock.calls[0][0].containerNumbers).toEqual(['C1', 'C2', 'C3'])

    // Two unique vessel visits (A shared by C1+C2, B for C3) → two fetches.
    expect(fetchVesselVisit).toHaveBeenCalledTimes(2)
    const fetchedRefs = fetchVesselVisit.mock.calls.map((c) => c[0].visitRef).sort()
    expect(fetchedRefs).toEqual(['26AAAA001', '26BBBB002'])

    // One terminal event emitted per container.
    const created = eventBus.emit.mock.calls.filter((c) => c[0] === 'terminal_tracking.terminal_event.created')
    expect(created).toHaveLength(3)
    expect(res).toMatchObject({ polled: 3, newEvents: 3 })
  })

  it('minimises rate-limit spend: 1 unit token + 2 vessel tokens, not 3 unit calls', async () => {
    const { service } = makeHarness()
    await service.pollAllActiveJobs('ten-1')
    // 1 (unit batch) + 2 (unique vessels) = 3 — versus 3 unit + 3 vessel pre-batching.
    expect(checkRateLimit).toHaveBeenCalledTimes(3)
  })

  it('scopes the due-jobs query to one terminal (lowercased) when terminalCode is given', async () => {
    const seen: Array<Record<string, unknown>> = []
    const em = {
      fork() { return this },
      async find(_e: unknown, where: Record<string, unknown>) { seen.push(where); return [] },
      create: (_e: unknown, d: Record<string, unknown>) => ({ ...d }),
      async flush() {},
    }
    const service = new TerminalTrackingService({
      em: () => em as never,
      eventBus: { emit: async () => {} } as never,
      terminalRegistry: { get: () => ({}) } as never,
      cacheService: { get: async () => null, set: async () => {} } as never,
    })
    const res = await service.pollAllActiveJobs('ten-1', 'org-1', 'BCT')
    expect(seen[0]).toMatchObject({ tenantId: 'ten-1', organizationId: 'org-1', terminalCode: 'bct', status: 'active' })
    expect(res).toMatchObject({ polled: 0 })
  })

  // Drives a failing /unit batch through the REAL recordJobError. One job preset
  // to retryCount 9 so the next failure is attempt 10 — the old threshold.
  function makeFailureHarness(err: unknown) {
    const due = [{
      id: 'job-x', organizationId: 'org-1', tenantId: 'ten-1', terminalCode: 'bct',
      containerNumber: 'C9', schedule: null, status: 'active', retryCount: 9, errorHistory: [] as unknown[],
    }]
    const adapter = {
      adapterType: 'n4', defaultEndpoints: { unit: '/unit', vessel: '/VESSEL' },
      fetchEvents: vi.fn(), fetchEventsBatch: vi.fn(async () => { throw err }),
      fetchVesselVisit: vi.fn(), testConnection: vi.fn(),
    }
    const em = {
      fork() { return this },
      async find(_e: unknown, where: Record<string, unknown>) { return where && 'status' in where ? due : [] },
      create: (_e: unknown, d: Record<string, unknown>) => ({ ...d }),
      async flush() {},
    }
    const eventBus = { emit: vi.fn(async () => {}) }
    const service = new TerminalTrackingService({
      em: () => em as never, eventBus: eventBus as never,
      terminalRegistry: { get: () => adapter } as never,
      cacheService: { get: async () => null, set: async () => {} } as never,
    })
    return { service, job: due[0] as Record<string, any>, eventBus }
  }

  // TC-TRACK-RETRY-003 — a transient upstream failure backs off but never fails the job
  it('TC-TRACK-RETRY-003: a 503 keeps the job active past MAX_RETRIES and backs it off', async () => {
    const { service, job, eventBus } = makeFailureHarness(
      new TerminalRequestError('Unit request failed (503) for bct', { httpStatus: 503 }),
    )
    const before = Date.now()
    const res = await service.pollAllActiveJobs('ten-1')

    expect(res).toMatchObject({ failed: 1 })
    expect(job.retryCount).toBe(10) // crossed the threshold…
    expect(job.status).toBe('active') // …but a transient error must NOT fail it
    expect(job.nextPollAt).toBeInstanceOf(Date)
    expect((job.nextPollAt as Date).getTime()).toBeGreaterThan(before) // backed off into the future
    expect(eventBus.emit).toHaveBeenCalledWith(
      'terminal_tracking.tracking_job.poll_failed',
      expect.objectContaining({ id: 'job-x', retryCount: 10 }),
    )
  })

  // TC-TRACK-RETRY-004 — a permanent failure exhausts the budget into 'failed'
  it('TC-TRACK-RETRY-004: a 404 at the retry ceiling flips the job to failed', async () => {
    const { service, job } = makeFailureHarness(
      new TerminalRequestError('Unit request failed (404) for bct', { httpStatus: 404 }),
    )
    await service.pollAllActiveJobs('ten-1')
    expect(job.retryCount).toBe(10)
    expect(job.status).toBe('failed')
  })

  // TC-TRACK-RETRY-005 — error history is capped newest-first and stamped
  it('TC-TRACK-RETRY-005: records the error newest-first and stamps lastPollAt', async () => {
    const { service, job } = makeFailureHarness(
      new TerminalRequestError('Unit request failed (502) for bct', { httpStatus: 502 }),
    )
    await service.pollAllActiveJobs('ten-1')
    expect(Array.isArray(job.errorHistory)).toBe(true)
    expect(job.errorHistory[0]).toMatchObject({ message: 'Unit request failed (502) for bct' })
    expect(typeof (job.errorHistory[0] as { date: string }).date).toBe('string')
    expect(job.lastPollAt).toBeInstanceOf(Date)
  })

  it('omits the terminal filter when terminalCode is not given (all terminals)', async () => {
    const seen: Array<Record<string, unknown>> = []
    const em = {
      fork() { return this },
      async find(_e: unknown, where: Record<string, unknown>) { seen.push(where); return [] },
      create: (_e: unknown, d: Record<string, unknown>) => ({ ...d }),
      async flush() {},
    }
    const service = new TerminalTrackingService({
      em: () => em as never,
      eventBus: { emit: async () => {} } as never,
      terminalRegistry: { get: () => ({}) } as never,
      cacheService: { get: async () => null, set: async () => {} } as never,
    })
    await service.pollAllActiveJobs('ten-1')
    expect(seen[0]).not.toHaveProperty('terminalCode')
  })
})
