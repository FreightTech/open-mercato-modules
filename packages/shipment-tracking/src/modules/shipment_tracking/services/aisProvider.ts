import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { AisConfig } from '../data/entities'
import {
  getVessel as defaultGetVessel,
  searchVesselByName as defaultSearchVesselByName,
  type OctopusClientConfig,
  type OctopusVessel,
  type OctopusVesselMatch,
} from '../lib/octopus-client'

/**
 * AIS fallback provider (Octopus backend).
 *
 * Responsibilities split cleanly:
 *  - resolveConfig: the per-tenant AisConfig row → an Octopus client config, or
 *    null when the fallback is off (disabled/soft-deleted/not configured). A
 *    disabled row is authoritative — there is no shared env account for AIS.
 *  - resolveVessel: turn whatever identity a leg carries (IMO, MMSI, or a vessel
 *    name) into a concrete Octopus vessel. IMO is tried first (stable identity),
 *    then MMSI, then a name search with deterministic disambiguation.
 *
 * The downstream event mapping + dispatch wiring land in a later phase; this
 * service is the testable core that those build on.
 */

export type AisProviderDeps = {
  em: () => EntityManager
  // Injectable for tests; default to the real Octopus client.
  getVessel?: typeof defaultGetVessel
  searchVesselByName?: typeof defaultSearchVesselByName
}

/** Whatever vessel identity a leg/shipment carries. All fields optional. */
export type VesselHint = {
  imo?: string | number | null
  mmsi?: string | number | null
  name?: string | null
}

/** Parse an IMO/MMSI (stored as text or number) to a positive integer id. */
function toVesselId(value: string | number | null | undefined): number | null {
  if (value == null) return null
  const n = typeof value === 'number' ? value : Number.parseInt(String(value).trim(), 10)
  return Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Normalize a vessel name for comparison: drop a trailing voyage token after a
 * slash (e.g. "RONG YI 28 / 109S"), collapse whitespace, upper-case. AIS feeds
 * and carrier data disagree on spacing/voyage suffixes, so compare on this form.
 */
export function normalizeVesselName(name: string): string {
  return name.split('/')[0].replace(/\s+/g, ' ').trim().toUpperCase()
}

/**
 * Pick the best vessel from name-search candidates. Prefer an exact
 * (normalized) name match; among the preferred pool prefer one carrying an IMO
 * (stabler than MMSI); only commit to a non-exact result when it is unambiguous
 * (a single candidate). Returns null rather than guess between rivals.
 */
export function pickBestVesselMatch(
  name: string,
  matches: readonly OctopusVesselMatch[],
): OctopusVesselMatch | null {
  const target = normalizeVesselName(name)
  const exact = matches.filter((m) => normalizeVesselName(m.name) === target)
  const pool = exact.length ? exact : matches
  if (pool.length === 0) return null
  const withImo = pool.find((m) => m.imo != null)
  if (withImo) return withImo
  return pool.length === 1 ? pool[0] : null
}

export class AisProvider {
  private readonly em: () => EntityManager
  private readonly getVessel: typeof defaultGetVessel
  private readonly searchVesselByName: typeof defaultSearchVesselByName

  constructor(deps: AisProviderDeps) {
    this.em = deps.em
    this.getVessel = deps.getVessel ?? defaultGetVessel
    this.searchVesselByName = deps.searchVesselByName ?? defaultSearchVesselByName
  }

  /**
   * The Octopus client config for a tenant, or null when the AIS fallback is not
   * usable (no row, disabled, soft-deleted, or missing key/base URL).
   */
  async resolveConfig(scope: {
    organizationId: string
    tenantId: string
  }): Promise<OctopusClientConfig | null> {
    const em = this.em()
    const row = await findOneWithDecryption(
      em,
      AisConfig,
      { organizationId: scope.organizationId, tenantId: scope.tenantId, deletedAt: null },
      undefined,
      { tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    if (!row) return null
    if (!row.isEnabled || !row.isActive) return null
    if (!row.apiKey || !row.baseUrl) return null
    return { baseUrl: row.baseUrl, apiKey: row.apiKey }
  }

  /**
   * Resolve a vessel from the best identity available: IMO, then MMSI, then a
   * name search. Returns null when nothing resolves (a normal miss — small
   * feeders without an IMO are often absent from AIS).
   */
  async resolveVessel(hint: VesselHint, config: OctopusClientConfig): Promise<OctopusVessel | null> {
    const imo = toVesselId(hint.imo)
    if (imo) {
      const v = await this.getVessel(imo, config)
      if (v) return v
    }

    const mmsi = toVesselId(hint.mmsi)
    if (mmsi) {
      const v = await this.getVessel(mmsi, config)
      if (v) return v
    }

    const name = hint.name?.trim()
    if (name) {
      const matches = await this.searchVesselByName(name, config)
      const picked = pickBestVesselMatch(name, matches)
      const id = picked ? (picked.imo ?? picked.mmsi) : null
      if (id) return this.getVessel(id, config)
    }

    return null
  }
}
