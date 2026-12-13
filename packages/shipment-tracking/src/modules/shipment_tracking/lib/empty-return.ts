/**
 * Container-journey completion detection (to stop polling a finished job).
 *
 * A container is done when the carrier reports either:
 *
 * - **Empty return** (DCSA carriers) — an actual (`ACT`) empty gate-in
 *   (`GTIN` + `emptyIndicatorCode === 'EMPTY'`) that comes AFTER the box
 *   travelled laden (an actual laden move of that container, or an actual
 *   discharge) or after the vessel actually arrived at the job's destination.
 *   The order matters: with stuffing at the shipper's premises a carrier reports
 *   the empty box gated in EMPTY at the stuffing place before it is packed, and
 *   an empty box picked up and handed back at origin is gated in EMPTY with no
 *   voyage at all. Neither ends a journey.
 * - **Delivered to consignee** (COSCO) — an actual `DLVR` event. COSCO never
 *   emits `GTIN`/`emptyIndicatorCode`, so it needs its own terminal signal.
 *   `DLVR` is COSCO-exclusive (no other adapter or fixture emits it), so this
 *   branch cannot prematurely stop a DCSA carrier. Note: we deliberately key on
 *   the `DLVR` *event code*, not the `DELIVERED` *status* — DCSA carriers reach
 *   `DELIVERED` via `GTOT`-at-destination (laden pickup) *before* the empty is
 *   returned, so a status-based stop would defeat the empty-return intent.
 *
 * A `TrackingJob` may cover many containers (Bill of Lading / Booking Number),
 * so a job is only complete when **every** discovered container is complete —
 * never on the first. Pure helpers: no DI, no persistence.
 *
 * Backup for missing events: empty gate-in (and COSCO `DLVR`) are sometimes
 * absent from carrier feeds, so `destinationArrivedBefore` stops a job once it
 * has arrived at its destination port and `STALE_AFTER_ARRIVAL_DAYS` have passed.
 */

/** Minimal event shape both a fetched and a persisted `TrackingEvent` satisfy. */
export type EmptyReturnEvent = {
  eventType: string
  eventCode: string
  eventClassifierCode?: string | null
  emptyIndicatorCode?: string | null
  equipmentReference?: string | null
  locationUnlocode?: string | null
  eventDateTime?: Date | string | null
}

/** Buffer after destination arrival before we stop a job whose empty-return event never arrived. */
export const STALE_AFTER_ARRIVAL_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

/** The `cutoff` for `destinationArrivedBefore`: arrivals at/before this are stale. */
export function staleArrivalCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - STALE_AFTER_ARRIVAL_DAYS * DAY_MS)
}

/** An actual empty gate-in — the empty container returned to a depot (DCSA). */
export function isEmptyGateIn(e: EmptyReturnEvent): boolean {
  return (
    e.eventType === 'EQUIPMENT' &&
    e.eventCode === 'GTIN' &&
    e.emptyIndicatorCode === 'EMPTY' &&
    e.eventClassifierCode === 'ACT'
  )
}

/** An actual delivery to consignee — COSCO's terminal signal (CS210 → DLVR). */
export function isFinalDelivery(e: EmptyReturnEvent): boolean {
  return e.eventType === 'EQUIPMENT' && e.eventCode === 'DLVR' && e.eventClassifierCode === 'ACT'
}

/**
 * An event that CAN end a container's journey: an empty return (DCSA) or a delivery
 * (COSCO). An empty return only ends it after the box travelled laden — see
 * `allContainersComplete`, which checks the order.
 */
export function isContainerComplete(e: EmptyReturnEvent): boolean {
  return isEmptyGateIn(e) || isFinalDelivery(e)
}

/**
 * An actual move of the container while full: any `ACT` equipment event flagged
 * LADEN, or an actual discharge that is not flagged EMPTY (some carriers leave the
 * flag off a discharge).
 */
export function isActualLadenMove(e: EmptyReturnEvent): boolean {
  if (e.eventType !== 'EQUIPMENT' || e.eventClassifierCode !== 'ACT') return false
  return e.emptyIndicatorCode === 'LADEN' || (e.eventCode === 'DISC' && e.emptyIndicatorCode !== 'EMPTY')
}

function timeOf(e: EmptyReturnEvent): number {
  return e.eventDateTime ? new Date(e.eventDateTime).getTime() : NaN
}

/**
 * True when the job has ≥1 discovered container and every one has completed its
 * journey, i.e. polling can stop. A container is complete when it was delivered
 * (COSCO `DLVR`), or returned empty AFTER it travelled laden or after the vessel
 * actually arrived at `destinationUnlocode`. An empty gate-in with neither before it
 * is the start of an export (stuffing at the shipper's) or a box handed back unused.
 */
export function allContainersComplete(
  events: readonly EmptyReturnEvent[],
  containerNumbers: ReadonlySet<string>,
  destinationUnlocode?: string | null,
): boolean {
  if (containerNumbers.size === 0) return false
  let arrivedAt = Infinity
  const delivered = new Set<string>()
  const firstLaden = new Map<string, number>()
  const lastEmptyBack = new Map<string, number>()
  for (const e of events) {
    const t = timeOf(e)
    if (!Number.isNaN(t) && isDestinationArrival(e, destinationUnlocode)) arrivedAt = Math.min(arrivedAt, t)
    const c = e.equipmentReference
    if (!c) continue
    if (isFinalDelivery(e)) delivered.add(c)
    if (Number.isNaN(t)) continue
    if (isActualLadenMove(e)) firstLaden.set(c, Math.min(firstLaden.get(c) ?? Infinity, t))
    if (isEmptyGateIn(e)) lastEmptyBack.set(c, Math.max(lastEmptyBack.get(c) ?? -Infinity, t))
  }
  for (const c of containerNumbers) {
    if (delivered.has(c)) continue
    const back = lastEmptyBack.get(c)
    if (back === undefined) return false
    const travelled = Math.min(firstLaden.get(c) ?? Infinity, arrivedAt)
    if (!(travelled < back)) return false
  }
  return true
}

/**
 * An actual arrival at the job's destination port — `ARRI` (transport) or `DISC`
 * (equipment), `ACT`, at the destination UNLOCODE. Destination-scoped by
 * construction: a null/unknown destination matches nothing, so the backup can
 * never fire for an in-transit shipment. Transshipment arrivals (different
 * UNLOCODE) are excluded.
 */
export function isDestinationArrival(
  e: EmptyReturnEvent,
  destinationUnlocode: string | null | undefined,
): boolean {
  if (!destinationUnlocode) return false
  return (
    (e.eventCode === 'ARRI' || e.eventCode === 'DISC') &&
    e.eventClassifierCode === 'ACT' &&
    !!e.locationUnlocode &&
    e.locationUnlocode.toUpperCase() === destinationUnlocode.toUpperCase()
  )
}

/**
 * Time-based backup: true when the shipment arrived at its destination port
 * at/before `cutoff` (i.e. long enough ago to stop even though the empty-return
 * event never arrived). Job-level — `ARRI` carries no container reference.
 */
export function destinationArrivedBefore(
  events: readonly EmptyReturnEvent[],
  destinationUnlocode: string | null | undefined,
  cutoff: Date,
): boolean {
  for (const e of events) {
    if (!isDestinationArrival(e, destinationUnlocode)) continue
    const t = e.eventDateTime ? new Date(e.eventDateTime).getTime() : NaN
    if (!Number.isNaN(t) && t <= cutoff.getTime()) return true
  }
  return false
}
