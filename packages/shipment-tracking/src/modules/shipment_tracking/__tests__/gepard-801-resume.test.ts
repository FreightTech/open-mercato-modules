/**
 * GEPARD-801 (GT 12.12: "Wznów" on a paused tracking job left it paused — 260 such jobs on tms-ft): the screen sends
 * PUT /api/shipment_tracking/tracking-jobs { id, status: 'active' }, and the route ran the pause command whatever the
 * status. The route now runs `shipment_tracking.tracking_job.set_status`, which picks the command by the status sent.
 * The commands run here with a stub database; the route's wiring is read from its source (the CRUD factory is an
 * external dependency the test runner does not transform, so it cannot be driven with its container stubbed).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { __trackingJobCommandsTestOnly } from '../commands/tracking-jobs'

const { setTrackingJobStatus } = __trackingJobCommandsTestOnly
const TENANT = '11111111-1111-4111-8111-111111111801'
const ORG = '22222222-2222-4222-8222-222222222801'
const JOB = '33333333-3333-4333-8333-333333333801'

let job: Record<string, unknown>
const emitted: Array<[string, Record<string, unknown>]> = []
function ctx() {
  const em = {
    fork: () => em,
    findOne: vi.fn(async (_entity: unknown, where: Record<string, unknown>) => (where.id === JOB && where.tenantId === TENANT && where.organizationId === ORG ? job : null)),
    flush: vi.fn(async () => undefined),
  }
  const eventBus = { emit: vi.fn(async (name: string, payload: Record<string, unknown>) => { emitted.push([name, payload]) }) }
  return { container: { resolve: (name: string) => (name === 'em' ? em : eventBus) }, auth: { tenantId: TENANT, organizationId: ORG } } as never
}
const run = (status?: string) => setTrackingJobStatus.execute({ id: JOB, tenantId: TENANT, organizationId: ORG, status }, ctx())

beforeEach(() => {
  const inAnHour = new Date(Date.now() + 3_600_000).toISOString()
  job = { id: JOB, tenantId: TENANT, organizationId: ORG, status: 'paused', schedule: [new Date(Date.now() - 3_600_000).toISOString(), inAnHour], nextPollAt: null }
  emitted.length = 0
})

describe('GEPARD-801: the status sent picks the tracking job\'s command', () => {
  it('"Wznów" (status active): the job is active again, its next poll from the schedule', async () => {
    await run('active')
    expect(job.status).toBe('active')
    expect(job.nextPollAt).toBeInstanceOf(Date)
    expect((job.nextPollAt as Date).getTime()).toBeGreaterThan(Date.now())
    expect(emitted).toEqual([['shipment_tracking.tracking_job.updated', expect.objectContaining({ id: JOB, status: 'active' })]])
  })

  it('status deactivated: deactivated, no next poll', async () => {
    job.status = 'active'
    await run('deactivated')
    expect([job.status, job.nextPollAt]).toEqual(['deactivated', null])
  })

  it('status paused, or none (older callers): paused, as before', async () => {
    job.status = 'active'
    await run('paused')
    expect(job.status).toBe('paused')
    job.status = 'active'
    await run(undefined)
    expect(job.status).toBe('paused')
  })

  it('another tenant\'s job: not found, nothing changed', async () => {
    await expect(setTrackingJobStatus.execute({ id: JOB, tenantId: TENANT, organizationId: '99999999-9999-4999-8999-999999999801', status: 'active' }, ctx())).rejects.toThrow()
    expect(job.status).toBe('paused')
  })

  it('the route\'s PUT runs it (it ran the pause command before)', () => {
    const route = readFileSync(join(__dirname, '..', 'api', 'tracking-jobs', 'route.ts'), 'utf8')
    const update = route.slice(route.indexOf('    update: {'), route.indexOf('    delete: {'))
    expect(update).toMatch(/commandId: 'shipment_tracking\.tracking_job\.set_status'/)
    expect(update).not.toMatch(/tracking_job\.pause/)
  })
})
