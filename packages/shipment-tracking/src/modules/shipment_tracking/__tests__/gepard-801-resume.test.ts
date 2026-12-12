/**
 * GEPARD-801 (GT 12.12: "Wznów" on a paused tracking job left it paused — 260 such jobs on tms-ft): the screen sends
 * PUT /api/shipment_tracking/tracking-jobs { id, status: 'active' }, and the route ran the pause command whatever the
 * status. The route now runs `shipment_tracking.tracking_job.update`: a status picks its command; no status (GEPARD-813,
 * the job drawer's edit — it paused the job and saved nothing) saves the fields sent and keeps the status.
 * The commands run here with a stub database; the route's wiring is read from its source (the CRUD factory is an
 * external dependency the test runner does not transform, so it cannot be driven with its container stubbed).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { __trackingJobCommandsTestOnly } from '../commands/tracking-jobs'

const { updateTrackingJob } = __trackingJobCommandsTestOnly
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
const run = (status?: string, fields: Record<string, unknown> = {}) => updateTrackingJob.execute({ id: JOB, tenantId: TENANT, organizationId: ORG, status, ...fields }, ctx())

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

  it('status paused: paused, as before', async () => {
    job.status = 'active'
    await run('paused')
    expect(job.status).toBe('paused')
  })

  it('GEPARD-813: no status (the drawer\'s edit) saves the fields and keeps the job active — it paused it and saved nothing', async () => {
    job.status = 'active'
    Object.assign(job, { carrierCode: 'MSCU', referenceType: 'container', referenceValue: 'MSCU1234565', originUnlocode: null, destinationUnlocode: null })
    await run(undefined, { carrierCode: 'MAEU', referenceValue: 'MSKU7654321', originUnlocode: 'CNSHA', destinationUnlocode: 'PLGDN' })
    expect(job).toMatchObject({ status: 'active', carrierCode: 'MAEU', referenceType: 'container', referenceValue: 'MSKU7654321', originUnlocode: 'CNSHA', destinationUnlocode: 'PLGDN' })
    expect(emitted).toEqual([['shipment_tracking.tracking_job.updated', expect.objectContaining({ id: JOB, status: 'active' })]])
    // A paused job edited stays paused.
    job.status = 'paused'
    await run(undefined, { originUnlocode: 'NLRTM' })
    expect([job.status, job.originUnlocode]).toEqual(['paused', 'NLRTM'])
  })

  it('another tenant\'s job: not found, nothing changed', async () => {
    await expect(updateTrackingJob.execute({ id: JOB, tenantId: TENANT, organizationId: '99999999-9999-4999-8999-999999999801', status: 'active' }, ctx())).rejects.toThrow()
    await expect(updateTrackingJob.execute({ id: JOB, tenantId: TENANT, organizationId: '99999999-9999-4999-8999-999999999801', referenceValue: 'X' } as never, ctx())).rejects.toThrow()
    expect(job.status).toBe('paused')
  })

  it('the route\'s PUT runs it (it ran the pause command before), and its schema keeps the drawer\'s fields', async () => {
    const { trackingJobUpdateSchema } = await import('../data/validators')
    const parsed = trackingJobUpdateSchema.parse({ id: JOB, tenantId: TENANT, organizationId: ORG, carrierCode: 'MAEU', referenceType: 'booking', referenceValue: 'BK99001', originUnlocode: 'CNSHA', destinationUnlocode: 'PLGDN' })
    expect(parsed).toMatchObject({ carrierCode: 'MAEU', referenceType: 'booking', referenceValue: 'BK99001', originUnlocode: 'CNSHA', destinationUnlocode: 'PLGDN' })
    const route = readFileSync(join(__dirname, '..', 'api', 'tracking-jobs', 'route.ts'), 'utf8')
    const update = route.slice(route.indexOf('    update: {'), route.indexOf('    delete: {'))
    expect(update).toMatch(/commandId: 'shipment_tracking\.tracking_job\.update'/)
    expect(update).not.toMatch(/tracking_job\.pause/)
  })
})
