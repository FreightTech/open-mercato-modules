/**
 * Octopus AIS vessel-api client — the backend for the `ais` tracking fallback.
 *
 * Octopus (`ais-system-ts`) ingests AISStream into Postgres and exposes a small
 * REST surface. We read vessel state by IMO/MMSI and resolve a vessel name to an
 * id. Auth is a bearer API key; the endpoint is published per tenant in
 * `AisConfig` (see data/entities.ts). Raw `fetch` is correct here — this is a
 * server-side lib, not UI (`apiCall` is the frontend helper).
 *
 * Contract (pinned with the Octopus PR, `ais-system-ts`):
 *   GET /vessel/:id         id = IMO or MMSI → { vessel: {...} } | 404
 *   GET /vessels/search?q=  normalized name match → [{ imo, mmsi, name, shipType }]
 *   Auth: `Authorization: Bearer <key>`; 401 → OctopusAuthError (account-level,
 *   not a per-job fault, so callers back the job off instead of burning retries).
 */

/** Per-request timeout. AIS polls run in a sequential job loop; a hung endpoint
 * would otherwise stall the worker. Aborted requests surface as a fetch error. */
const REQUEST_TIMEOUT_MS = 8_000

export type OctopusClientConfig = {
  baseUrl: string
  apiKey: string
}

export type OctopusVessel = {
  imo: number | null
  mmsi: number | null
  name: string | null
  callSign: string | null
  shipType: string | null
  status: string | null
  latitude: number | null
  longitude: number | null
  heading: number | null
  positionAt: string | null
  destination: string | null
  destinationLocode: string | null
}

export type OctopusVesselMatch = {
  imo: number | null
  mmsi: number | null
  name: string
  shipType: string | null
}

/** HTTP 401 — missing/invalid/expired key. Account-level, like ShipsGo's 403. */
export class OctopusAuthError extends Error {
  constructor(message = 'Octopus authentication failed (HTTP 401)') {
    super(message)
    this.name = 'OctopusAuthError'
  }
}

/** Any other non-2xx (404 is "no vessel" and returns null, not an error). */
export class OctopusRequestError extends Error {
  readonly status: number
  constructor(status: number, message?: string) {
    super(message ?? `Octopus request failed (HTTP ${status})`)
    this.name = 'OctopusRequestError'
    this.status = status
  }
}

function authHeaders(cfg: OctopusClientConfig): Record<string, string> {
  return { Authorization: `Bearer ${cfg.apiKey}`, Accept: 'application/json' }
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

async function octopusFetch(url: string, cfg: OctopusClientConfig): Promise<Response> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(url, { headers: authHeaders(cfg), signal: controller.signal })
  } finally {
    clearTimeout(timeout)
  }
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null
}

function mapVessel(raw: Record<string, any>): OctopusVessel {
  const pos = (raw.lastPosition ?? {}) as Record<string, unknown>
  const destPort = (raw.lastDestinationPort ?? {}) as Record<string, unknown>
  return {
    imo: num(raw.imo),
    mmsi: num(raw.mmsi),
    name: str(raw.name),
    callSign: str(raw.callsign ?? raw.callSign),
    shipType: str(raw.shipType ?? raw.ship_type),
    status: str(raw.status),
    latitude: num(pos.lat ?? pos.latitude),
    longitude: num(pos.lng ?? pos.longitude),
    heading: num(raw.lastHeading ?? raw.heading),
    positionAt: str(raw.lastPositionAt ?? raw.positionAt ?? pos.at),
    destination: str(raw.lastDestination ?? raw.destination),
    destinationLocode: str(destPort.locode),
  }
}

/** Fetch a vessel by IMO or MMSI. Returns null on 404 (unknown vessel). */
export async function getVessel(
  idOrMmsi: number,
  cfg: OctopusClientConfig,
): Promise<OctopusVessel | null> {
  const res = await octopusFetch(`${trimBase(cfg.baseUrl)}/vessel/${idOrMmsi}`, cfg)
  if (res.status === 404) return null
  if (res.status === 401) throw new OctopusAuthError()
  if (!res.ok) throw new OctopusRequestError(res.status)
  const body = (await res.json()) as { vessel?: Record<string, any> }
  if (!body?.vessel) return null
  return mapVessel(body.vessel)
}

/** Resolve a vessel name to candidate vessels (empty array when none match). */
export async function searchVesselByName(
  name: string,
  cfg: OctopusClientConfig,
): Promise<OctopusVesselMatch[]> {
  const q = name.trim()
  if (!q) return []
  const res = await octopusFetch(`${trimBase(cfg.baseUrl)}/vessels/search?q=${encodeURIComponent(q)}`, cfg)
  if (res.status === 401) throw new OctopusAuthError()
  if (!res.ok) throw new OctopusRequestError(res.status)
  const body = (await res.json()) as Array<Record<string, any>> | { vessels?: Array<Record<string, any>> }
  const rows = Array.isArray(body) ? body : (body?.vessels ?? [])
  return rows
    .map((r) => ({
      imo: num(r.imo),
      mmsi: num(r.mmsi),
      name: String(r.name ?? ''),
      shipType: str(r.shipType ?? r.ship_type),
    }))
    .filter((r) => r.name.length > 0)
}
