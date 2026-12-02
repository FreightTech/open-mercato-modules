import { registerCommand } from '@open-mercato/shared/lib/commands'
import type { CommandHandler, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { registerSchedulerSafeCommands } from '@open-mercato/scheduler/modules/scheduler/lib/scheduler-safe-commands'
import type { TerminalTrackingService } from '../services/terminalTrackingService'

function ensureScope(ctx: CommandRuntimeContext, tenantId: string, organizationId?: string) {
  if (ctx.auth?.tenantId && ctx.auth.tenantId !== tenantId) throw new Error('Tenant mismatch')
  if (organizationId && !ctx.auth?.isSuperAdmin && ctx.auth?.organizationId && ctx.auth.organizationId !== organizationId) {
    throw new Error('Organization mismatch')
  }
}

// `terminalCode` (optional) scopes the run to one terminal, so a caller can schedule each
// terminal on its own cadence. Omitted = all terminals (unchanged behaviour).
type PollAllInput = { tenantId: string; organizationId?: string; terminalCode?: string }
type PollAllResult = { polled: number; newEvents: number; failed: number }

const pollAllActiveJobs: CommandHandler<PollAllInput, PollAllResult> = {
  id: 'terminal_tracking.tracking.poll_all',
  async execute(input, ctx) {
    ensureScope(ctx, input.tenantId, input.organizationId)
    const service = ctx.container.resolve<TerminalTrackingService>('terminalTrackingService')
    return service.pollAllActiveJobs(input.tenantId, input.organizationId, input.terminalCode)
  },
  buildLog({ result, input }) {
    return {
      actionLabel: input.terminalCode ? `Poll terminal tracking jobs (${input.terminalCode})` : 'Poll all terminal tracking jobs',
      resourceKind: 'terminal_tracking.tracking',
      resourceId: input.organizationId ?? input.tenantId,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      details: { polled: result.polled, newEvents: result.newEvents, failed: result.failed, terminalCode: input.terminalCode ?? null },
    }
  },
}

registerCommand(pollAllActiveJobs)

// Target of the module's seeded "Terminal Tracking Poll" schedule
// (lib/ensure-schedule.ts). Without this allowlist entry the scheduler's UI
// update route rejects the command target with HTTP 400, so the schedule can
// run but can never be re-enabled from the scheduler screen once disabled.
registerSchedulerSafeCommands([
  { commandId: 'terminal_tracking.tracking.poll_all', requiredFeatures: ['terminal_tracking.tracking_jobs.manage'] },
])
