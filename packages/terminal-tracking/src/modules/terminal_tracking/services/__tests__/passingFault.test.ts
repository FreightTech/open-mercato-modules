/**
 * 28.12: a DCT outage (503) on 26.12 failed every job polled in it for good (10 errors in a row), and nothing polled a
 * failed job again — the gate-out of every box that left the yard after it was never read. A passing fault of the
 * terminal (5xx, 429, a broken connection) keeps the job active and spaces its polls out; any other fault fails it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { checkRateLimit, findOneWithDecryption } = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  findOneWithDecryption: vi.fn(),
}))
vi.mock('../../lib/rate-limiter', () => ({ checkRateLimit }))
vi.mock('@open-mercato/shared/lib/encryption/find', () => ({ findOneWithDecryption }))

import { TerminalTrackingService } from '../terminalTrackingService'
import { isPassingTerminalFault, passingFaultWait, PASSING_FAULT_FIRST_WAIT_MS, PASSING_FAULT_MAX_WAIT_MS } from '../../lib/passing-fault'

const CONFIG = {
  terminalCode: 'dct', adapterType: 'n4', displayName: 'Test terminal', baseUrl: 'https://terminal.example/', endpoints: { unit: '/unit', vessel: '/VESSEL' },
  authType: 'oauth2_password', tokenUrl: null, scope: null, clientId: null, authConfig: null, rateLimitRequests: 200, rateLimitWindowSeconds: 60,
  unlocode: 'PLXXX', smdgCodes: [], bicCodes: [], vesselCacheTtlSeconds: null,
}

function harness(error: Error, retryCount: number) {
  const job = { id: 'job-1', organizationId: 'org-1', tenantId: 'ten-1', terminalCode: 'dct', containerNumber: 'TEST1234567', schedule: null,
    status: 'active', retryCount, errorHistory: [] as unknown[], nextPollAt: null as Date | null, lastPollAt: null as Date | null }
  const adapter = { adapterType: 'n4', defaultEndpoints: {}, fetchEvents: vi.fn(), fetchEventsBatch: vi.fn(async () => { throw error }), fetchVesselVisit: vi.fn(), testConnection: vi.fn() }
  const em = {
    fork() { return this },
    async find(_e: unknown, where: Record<string, unknown>) { return where && 'status' in where ? [job] : [] },
    create: (_e: unknown, d: Record<string, unknown>) => ({ ...d }),
    async flush() {},
  }
  const service = new TerminalTrackingService({
    em: () => em as never,
    eventBus: { emit: vi.fn(async () => {}) } as never,
    terminalRegistry: { get: () => adapter } as never,
    cacheService: { get: async () => null, set: async () => {} } as never,
  })
  return { service, job }
}

beforeEach(() => {
  vi.clearAllMocks()
  checkRateLimit.mockResolvedValue({ allowed: true })
  findOneWithDecryption.mockResolvedValue({ ...CONFIG })
})

describe('a terminal outage does not end a job', () => {
  it('tells a passing fault of the terminal from a fault of the box', () => {
    expect(isPassingTerminalFault('Unit request failed (503) for dct')).toBe(true)
    expect(isPassingTerminalFault('Unit request failed (502) for dct')).toBe(true)
    expect(isPassingTerminalFault('Unit request failed (429) for dct')).toBe(true)
    expect(isPassingTerminalFault('fetch failed')).toBe(true)
    expect(isPassingTerminalFault('socket hang up')).toBe(true)
    expect(isPassingTerminalFault('Unexpected token < in JSON at position 0')).toBe(true)
    expect(isPassingTerminalFault('"<!DOCTYPE "... is not valid JSON')).toBe(true)
    expect(isPassingTerminalFault('Unit request failed (404) for dct')).toBe(false)
    expect(isPassingTerminalFault('INCOS container lookup unauthorized (401) for bct')).toBe(false)
    expect(isPassingTerminalFault("No active terminal config/adapter for 'dct'")).toBe(false)
    expect(isPassingTerminalFault(undefined)).toBe(false)
  })

  it('waits 15 minutes after the 10th passing fault, twice as long after each next one, at most 6 hours', () => {
    expect(passingFaultWait(0)).toBe(PASSING_FAULT_FIRST_WAIT_MS)
    expect(passingFaultWait(1)).toBe(2 * PASSING_FAULT_FIRST_WAIT_MS)
    expect(passingFaultWait(3)).toBe(8 * PASSING_FAULT_FIRST_WAIT_MS)
    expect(passingFaultWait(50)).toBe(PASSING_FAULT_MAX_WAIT_MS)
  })

  it('the 10th 503 in a row keeps the job active and moves its next poll out', async () => {
    const { service, job } = harness(new Error('Unit request failed (503) for dct'), 9)
    const before = Date.now()
    await service.pollAllActiveJobs('ten-1')
    expect(job.retryCount).toBe(10)
    expect(job.status).toBe('active')
    expect(job.nextPollAt!.getTime()).toBeGreaterThanOrEqual(before + PASSING_FAULT_FIRST_WAIT_MS)
    expect(job.nextPollAt!.getTime()).toBeLessThanOrEqual(Date.now() + PASSING_FAULT_FIRST_WAIT_MS)
  })

  it('a 503 before the 10th leaves the job as it was: active, polled on its next tick', async () => {
    const { service, job } = harness(new Error('Unit request failed (503) for dct'), 3)
    await service.pollAllActiveJobs('ten-1')
    expect(job).toMatchObject({ retryCount: 4, status: 'active', nextPollAt: null })
  })

  it('the 10th fault of the box itself still fails the job', async () => {
    const { service, job } = harness(new Error('Unit request failed (404) for dct'), 9)
    await service.pollAllActiveJobs('ten-1')
    expect(job).toMatchObject({ retryCount: 10, status: 'failed', nextPollAt: null })
  })
})
