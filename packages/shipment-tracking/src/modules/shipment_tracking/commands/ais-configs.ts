import { registerCommand } from '@open-mercato/shared/lib/commands'
import type { CommandHandler, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { AisConfig } from '../data/entities'
import type { AisConfigUpsertInput } from '../data/validators'

function ensureScope(ctx: CommandRuntimeContext, tenantId: string, organizationId: string) {
  if (ctx.auth?.tenantId && ctx.auth.tenantId !== tenantId) {
    throw new Error('Tenant mismatch')
  }
  if (!ctx.auth?.isSuperAdmin && ctx.auth?.organizationId && ctx.auth.organizationId !== organizationId) {
    throw new Error('Organization mismatch')
  }
}

/**
 * Upsert the AIS fallback config — one row per organization/tenant. The api_key
 * sentinel '__UNCHANGED__' leaves the stored (encrypted) key intact so the UI
 * can round-trip without ever seeing the plaintext.
 */
const upsertAisConfig: CommandHandler<AisConfigUpsertInput, { id: string }> = {
  id: 'shipment_tracking.ais_config.upsert',

  async execute(input, ctx) {
    ensureScope(ctx, input.tenantId, input.organizationId)

    const em = ctx.container.resolve<EntityManager>('em').fork()

    let config = await findOneWithDecryption(
      em,
      AisConfig,
      { organizationId: input.organizationId, tenantId: input.tenantId },
      {},
      { tenantId: input.tenantId, organizationId: input.organizationId },
    )

    if (config) {
      config.isEnabled = input.isEnabled
      if (input.apiKey && input.apiKey !== '__UNCHANGED__') {
        config.apiKey = input.apiKey
      }
      config.baseUrl = input.baseUrl
      config.backend = input.backend
      // Re-configuring after a soft delete revives the row.
      config.isActive = true
      config.deletedAt = null
    } else {
      config = em.create(AisConfig, {
        organizationId: input.organizationId,
        tenantId: input.tenantId,
        isEnabled: input.isEnabled,
        apiKey: input.apiKey,
        baseUrl: input.baseUrl,
        backend: input.backend,
      })
    }

    await em.flush()

    return { id: config.id }
  },
}

const deleteAisConfig: CommandHandler<{ tenantId: string; organizationId: string }, { success: boolean }> = {
  id: 'shipment_tracking.ais_config.delete',

  async execute(input, ctx) {
    ensureScope(ctx, input.tenantId, input.organizationId)

    const em = ctx.container.resolve<EntityManager>('em').fork()

    const config = await findOneWithDecryption(
      em,
      AisConfig,
      { organizationId: input.organizationId, tenantId: input.tenantId },
      {},
      { tenantId: input.tenantId, organizationId: input.organizationId },
    )

    if (config) {
      // Soft-delete: keep the row (and its encrypted key) for audit, stop it
      // driving fallback. resolveConfig filters `deletedAt: null`, so a
      // soft-deleted config behaves like no row (fallback disabled).
      config.isActive = false
      config.deletedAt = new Date()
      await em.flush()
    }

    return { success: true }
  },
}

registerCommand(upsertAisConfig)
registerCommand(deleteAisConfig)
