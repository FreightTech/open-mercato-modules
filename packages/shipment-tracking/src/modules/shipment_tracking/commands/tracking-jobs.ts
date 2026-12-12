import { registerCommand } from '@open-mercato/shared/lib/commands'
import type { CommandHandler, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import type { EntityManager } from '@mikro-orm/core'
import type { EventBus } from '@open-mercato/events'
import { TrackingJob } from '../data/entities'
import { generatePollSchedule, getNextPollDate } from '../lib/schedule-generator'
import type { TrackingJobCreateInput } from '../data/validators'

function ensureScope(ctx: CommandRuntimeContext, tenantId: string, organizationId: string) {
  if (ctx.auth?.tenantId && ctx.auth.tenantId !== tenantId) {
    throw new Error('Tenant mismatch')
  }
  if (!ctx.auth?.isSuperAdmin && ctx.auth?.organizationId && ctx.auth.organizationId !== organizationId) {
    throw new Error('Organization mismatch')
  }
}

const createTrackingJob: CommandHandler<TrackingJobCreateInput, { id: string }> = {
  id: 'shipment_tracking.tracking_job.create',

  async execute(input, ctx) {
    ensureScope(ctx, input.tenantId, input.organizationId)

    const em = ctx.container.resolve<EntityManager>('em').fork()
    const eventBus = ctx.container.resolve<EventBus>('eventBus')

    // Generate schedule if not provided
    const schedule = input.schedule ?? generatePollSchedule({})
    const nextPollAt = getNextPollDate(schedule)

    const job = em.create(TrackingJob, {
      organizationId: input.organizationId,
      tenantId: input.tenantId,
      carrierCode: input.carrierCode,
      referenceType: input.referenceType,
      referenceValue: input.referenceValue,
      originUnlocode: input.originUnlocode,
      destinationUnlocode: input.destinationUnlocode,
      status: 'active',
      schedule,
      nextPollAt,
    })

    await em.flush()

    await eventBus.emit('shipment_tracking.tracking_job.created', {
      id: job.id,
      carrierCode: job.carrierCode,
      referenceType: job.referenceType,
      referenceValue: job.referenceValue,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })

    return { id: job.id }
  },
}

const pauseTrackingJob: CommandHandler<{ id: string; tenantId: string; organizationId: string }, { id: string }> = {
  id: 'shipment_tracking.tracking_job.pause',

  async execute(input, ctx) {
    ensureScope(ctx, input.tenantId, input.organizationId)

    const em = ctx.container.resolve<EntityManager>('em').fork()
    const eventBus = ctx.container.resolve<EventBus>('eventBus')

    const job = await em.findOne(TrackingJob, {
      id: input.id,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    if (!job) throw new Error('Tracking job not found')

    job.status = 'paused'
    await em.flush()

    await eventBus.emit('shipment_tracking.tracking_job.updated', {
      id: job.id,
      status: 'paused',
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })

    return { id: job.id }
  },
}

const resumeTrackingJob: CommandHandler<{ id: string; tenantId: string; organizationId: string }, { id: string }> = {
  id: 'shipment_tracking.tracking_job.resume',

  async execute(input, ctx) {
    ensureScope(ctx, input.tenantId, input.organizationId)

    const em = ctx.container.resolve<EntityManager>('em').fork()
    const eventBus = ctx.container.resolve<EventBus>('eventBus')

    const job = await em.findOne(TrackingJob, {
      id: input.id,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    if (!job) throw new Error('Tracking job not found')

    job.status = 'active'

    // Recalculate next poll from schedule
    if (job.schedule) {
      job.nextPollAt = getNextPollDate(job.schedule)
    }

    await em.flush()

    await eventBus.emit('shipment_tracking.tracking_job.updated', {
      id: job.id,
      status: 'active',
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })

    return { id: job.id }
  },
}

const deactivateTrackingJob: CommandHandler<{ id: string; tenantId: string; organizationId: string }, { id: string }> = {
  id: 'shipment_tracking.tracking_job.deactivate',

  async execute(input, ctx) {
    ensureScope(ctx, input.tenantId, input.organizationId)

    const em = ctx.container.resolve<EntityManager>('em').fork()
    const eventBus = ctx.container.resolve<EventBus>('eventBus')

    const job = await em.findOne(TrackingJob, {
      id: input.id,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    if (!job) throw new Error('Tracking job not found')

    job.status = 'deactivated'
    job.nextPollAt = null
    await em.flush()

    await eventBus.emit('shipment_tracking.tracking_job.completed', {
      id: job.id,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })

    return { id: job.id }
  },
}

type TrackingJobUpdate = {
  id: string
  tenantId: string
  organizationId: string
  status?: string | null
  carrierCode?: string
  referenceType?: string
  referenceValue?: string
  originUnlocode?: string | null
  destinationUnlocode?: string | null
  schedule?: string[] | null
  nextPollAt?: Date | null
}

/** The job's fields a PUT may change without touching its status (the drawer's edit). */
const EDITABLE_FIELDS = ['carrierCode', 'referenceType', 'referenceValue', 'originUnlocode', 'destinationUnlocode', 'schedule', 'nextPollAt'] as const

/**
 * PUT /api/shipment_tracking/tracking-jobs — it was pinned to the pause command, whatever the body said:
 * - GEPARD-801 (GT 12.12: 260 paused jobs, "Wznów" left every one paused): a status picks its command — `active` →
 *   resume (the next poll from the schedule), `deactivated` → deactivate, any other status → pause;
 * - GEPARD-813: no status — the job drawer's edit — saves the fields sent and leaves the status as it is (it paused the
 *   job and saved nothing: tracking switched itself off).
 */
const updateTrackingJob: CommandHandler<TrackingJobUpdate, { id: string }> = {
  id: 'shipment_tracking.tracking_job.update',

  async execute(input, ctx) {
    const scope = { id: input.id, tenantId: input.tenantId, organizationId: input.organizationId }
    if (input.status) {
      const target = input.status === 'active' ? resumeTrackingJob : input.status === 'deactivated' ? deactivateTrackingJob : pauseTrackingJob
      return target.execute(scope, ctx)
    }
    ensureScope(ctx, input.tenantId, input.organizationId)
    const em = ctx.container.resolve<EntityManager>('em').fork()
    const eventBus = ctx.container.resolve<EventBus>('eventBus')
    const job = await em.findOne(TrackingJob, scope)
    if (!job) throw new Error('Tracking job not found')
    const target = job as unknown as Record<string, unknown>
    // What the job tracks, as it was: the drawer sends carrier and reference with every save, so only a real change
    // counts (p36's check: a new number kept the provider's old shipment — polled the old container under the new one).
    const identity = (j: Record<string, unknown>) => [j.carrierCode, j.referenceType, j.referenceValue].map((v) => String(v ?? '').trim().toUpperCase()).join('|')
    const before = identity(target)
    for (const field of EDITABLE_FIELDS) {
      if (input[field] !== undefined) target[field] = input[field]
    }
    if (identity(target) !== before) {
      // Another shipment: the provider's id is the old one's — the next poll registers anew; its not-found count is
      // the old one's too. An active job is polled now.
      target.providerShipmentId = null
      target.notFoundCount = 0
      target.notFoundSince = null
      target.retryCount = 0
      if (job.status === 'active') target.nextPollAt = new Date()
    }
    await em.flush()
    await eventBus.emit('shipment_tracking.tracking_job.updated', {
      id: job.id,
      status: job.status,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    return { id: job.id }
  },
}

registerCommand(createTrackingJob)
registerCommand(pauseTrackingJob)
registerCommand(resumeTrackingJob)
registerCommand(deactivateTrackingJob)
registerCommand(updateTrackingJob)

/** Test-only: the handlers, to run them with a stub database. */
export const __trackingJobCommandsTestOnly = { pauseTrackingJob, resumeTrackingJob, deactivateTrackingJob, updateTrackingJob }
