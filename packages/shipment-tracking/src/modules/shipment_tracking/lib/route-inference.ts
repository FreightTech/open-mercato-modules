import type { CarrierFetchedEvent } from './carrier-adapter'

export interface InferredRoute {
  originUnlocode: string | null
  destinationUnlocode: string | null
  confidence: {
    origin: 'high' | 'medium' | 'low' | null
    destination: 'high' | 'medium' | 'low' | null
  }
}

/**
 * Checks if the facility type represents a port or intermodal terminal.
 * Used to filter out client locations (CLOC) and depots (DEPO) when inferring ports.
 *
 * Valid facility types for port inference:
 * - POTE: Port Terminal
 * - INTE: Intermodal Terminal (rail/truck interchange)
 */
function isPortOrTerminal(facilityTypeCode: string | null | undefined): boolean {
  if (!facilityTypeCode) return false
  return facilityTypeCode === 'POTE' || facilityTypeCode === 'INTE'
}

/**
 * Checks if the facility type is a known non-port location (client site or depot).
 * Used to filter out these locations when inferring destination ports.
 */
function isNonPortLocation(facilityTypeCode: string | null | undefined): boolean {
  if (!facilityTypeCode) return false
  // CLOC = Client Location, DEPO = Depot - these are inland delivery points
  return facilityTypeCode === 'CLOC' || facilityTypeCode === 'DEPO'
}

/**
 * Infers origin and destination ports from DCSA tracking events.
 *
 * Strategy for DESTINATION:
 * 1. Last EST/PLN ARRI event at a port terminal (POTE/INTE) → high confidence
 * 2. The later of the last ACT vessel ARRI and the last ACT DISC, unless the cargo was loaded again at that port
 *    afterwards (a transshipment) → high for an ARRI, medium for a DISC; otherwise unknown
 *
 * IMPORTANT: We filter by facilityTypeCode to exclude client locations (CLOC)
 * and depots (DEPO) which are inland delivery points, not ports.
 *
 * Strategy for ORIGIN:
 * 1. First ACT DEPA on VESSEL with exportVoyageNumber → high confidence (departure from load port)
 * 2. First LOAD event on VESSEL → high confidence (where cargo was first loaded)
 * 3. First GTIN (LADEN) event → medium confidence (gate-in at origin)
 *
 * Key insight:
 * - exportVoyageNumber indicates outbound leg (origin side)
 * - importVoyageNumber indicates inbound leg (destination side)
 */
export function inferRouteFromEvents(events: CarrierFetchedEvent[]): InferredRoute {
  const result: InferredRoute = {
    originUnlocode: null,
    destinationUnlocode: null,
    confidence: {
      origin: null,
      destination: null,
    },
  }

  if (!events || events.length === 0) {
    return result
  }

  // Sort events by datetime for chronological processing
  const sortedEvents = [...events].sort(
    (a, b) => a.eventDateTime.getTime() - b.eventDateTime.getTime()
  )

  // ─── DESTINATION INFERENCE ─────────────────────────────────────────
  // For transshipment voyages, there are multiple ARRI events (one per port).
  // The LAST arrival event at a PORT TERMINAL is the final destination.
  // We explicitly filter out client locations (CLOC) and depots (DEPO).

  // Strategy 1: Look for LAST ARRI event (EST or PLN), excluding known non-port locations
  // PLN (planned) and EST (estimated) both indicate scheduled arrivals.
  // We take the LAST one as the final destination, filtering out client locations/depots.
  // Note: We use "exclude non-port" rather than "include only port" to handle cases
  // where facilityTypeCode is not provided (common in many carriers' responses).
  const plannedArriEvents = sortedEvents.filter(
    (e) =>
      e.eventType === 'TRANSPORT' &&
      e.eventCode === 'ARRI' &&
      (e.eventClassifierCode === 'EST' || e.eventClassifierCode === 'PLN') &&
      e.locationUnlocode &&
      !isNonPortLocation(e.facilityTypeCode)
  )

  if (plannedArriEvents.length > 0) {
    // Take the last planned arrival - this is the final port destination
    const lastPlannedArri = plannedArriEvents[plannedArriEvents.length - 1]
    result.destinationUnlocode = lastPlannedArri.locationUnlocode!
    // High confidence if we have facility type info confirming it's a port, otherwise still high for PLN/EST
    result.confidence.destination = 'high'
  }

  // Strategy 2: the last port where cargo actually came off a vessel — an ACT vessel ARRI or an ACT DISC, whichever
  // is LATER — and was not loaded onto a vessel there again afterwards. GEPARD-450: carriers (MSC) often send no ARRI
  // at the final port, only the container's DISC there; taking the last ARRI alone made a transshipment port (Ningbo,
  // Singapore) the destination and its arrival the ATA. A port the cargo was reloaded at is a transshipment, never
  // the destination: with nothing after it the voyage is still under way and the destination stays unknown.
  if (!result.destinationUnlocode) {
    const actArrivals = sortedEvents.filter(
      (e) =>
        e.eventClassifierCode === 'ACT' &&
        e.locationUnlocode &&
        !isNonPortLocation(e.facilityTypeCode) &&
        ((e.eventType === 'TRANSPORT' && e.eventCode === 'ARRI' && e.modeOfTransport === 'VESSEL') ||
          (e.eventType === 'EQUIPMENT' && e.eventCode === 'DISC' && (!e.modeOfTransport || e.modeOfTransport === 'VESSEL')))
    )
    const port = (e: { locationUnlocode?: string | null }) => (e.locationUnlocode ?? '').toUpperCase()
    // A reload counts only onto a vessel: a rail or barge load at the port of discharge is on-carriage, not a
    // transshipment (the voyage did end there). A missing mode is read as a vessel load (carriers often omit it).
    const isVesselLoad = (e: CarrierFetchedEvent) =>
      e.eventType === 'EQUIPMENT' &&
      e.eventCode === 'LOAD' &&
      e.eventClassifierCode === 'ACT' &&
      (!e.modeOfTransport || e.modeOfTransport === 'VESSEL')
    // A port where cargo arrived and was then loaded onto a vessel again is a transshipment port for the whole
    // booking: a container still waiting there for its connection does not make it the destination.
    const transshipmentPorts = new Set(
      actArrivals
        .filter((a) => sortedEvents.some((e) => isVesselLoad(e) && port(e) === port(a) && e.eventDateTime.getTime() > a.eventDateTime.getTime()))
        .map(port)
    )
    const finalArrivals = actArrivals.filter((a) => !transshipmentPorts.has(port(a)))
    const last = finalArrivals[finalArrivals.length - 1]
    if (last) {
      result.destinationUnlocode = last.locationUnlocode!
      // High when the vessel's own arrival at that port was reported, medium on the container's discharge alone.
      const vesselArrived = finalArrivals.some((e) => e.eventCode === 'ARRI' && port(e) === port(last))
      result.confidence.destination = vesselArrived ? 'high' : 'medium'
    }
  }

  // ─── ORIGIN INFERENCE ──────────────────────────────────────────────

  // Strategy 1: First ACT DEPA on VESSEL with exportVoyageNumber
  const firstVesselDepa = sortedEvents.find(
    (e) =>
      e.eventType === 'TRANSPORT' &&
      e.eventCode === 'DEPA' &&
      e.eventClassifierCode === 'ACT' &&
      e.modeOfTransport === 'VESSEL' &&
      e.carrierExportVoyageNumber &&
      e.locationUnlocode
  )

  if (firstVesselDepa?.locationUnlocode) {
    result.originUnlocode = firstVesselDepa.locationUnlocode
    result.confidence.origin = 'high'
  }

  // Strategy 2: First LOAD event on VESSEL
  if (!result.originUnlocode) {
    const firstLoad = sortedEvents.find(
      (e) =>
        e.eventType === 'EQUIPMENT' &&
        e.eventCode === 'LOAD' &&
        e.eventClassifierCode === 'ACT' &&
        e.modeOfTransport === 'VESSEL' &&
        e.locationUnlocode
    )

    if (firstLoad?.locationUnlocode) {
      result.originUnlocode = firstLoad.locationUnlocode
      result.confidence.origin = 'high'
    }
  }

  // Strategy 3: First GTIN (LADEN) event at a port terminal (fallback)
  // Only consider events at port terminals (POTE), not inland depots (DEPO)
  if (!result.originUnlocode) {
    const firstGtinLaden = sortedEvents.find(
      (e) =>
        e.eventType === 'EQUIPMENT' &&
        e.eventCode === 'GTIN' &&
        e.emptyIndicatorCode === 'LADEN' &&
        e.eventClassifierCode === 'ACT' &&
        e.locationUnlocode &&
        e.facilityTypeCode === 'POTE' // Port Terminal only
    )

    if (firstGtinLaden?.locationUnlocode) {
      result.originUnlocode = firstGtinLaden.locationUnlocode
      result.confidence.origin = 'medium'
    }
  }

  // Strategy 4: First EST/PLN DEPA on VESSEL (for pre-departure tracking)
  // When no actual events exist yet, use planned departure to infer origin
  if (!result.originUnlocode) {
    const firstPlannedDepa = sortedEvents.find(
      (e) =>
        e.eventType === 'TRANSPORT' &&
        e.eventCode === 'DEPA' &&
        (e.eventClassifierCode === 'EST' || e.eventClassifierCode === 'PLN') &&
        e.modeOfTransport === 'VESSEL' &&
        e.locationUnlocode
    )

    if (firstPlannedDepa?.locationUnlocode) {
      result.originUnlocode = firstPlannedDepa.locationUnlocode
      result.confidence.origin = 'medium' // Lower confidence for planned events
    }
  }

  // Strategy 5: First PLN LOAD event on VESSEL (for pre-departure tracking)
  if (!result.originUnlocode) {
    const firstPlannedLoad = sortedEvents.find(
      (e) =>
        e.eventType === 'EQUIPMENT' &&
        e.eventCode === 'LOAD' &&
        (e.eventClassifierCode === 'EST' || e.eventClassifierCode === 'PLN') &&
        e.modeOfTransport === 'VESSEL' &&
        e.locationUnlocode
    )

    if (firstPlannedLoad?.locationUnlocode) {
      result.originUnlocode = firstPlannedLoad.locationUnlocode
      result.confidence.origin = 'medium'
    }
  }

  return result
}

/**
 * Validates a UN/LOCODE format.
 * Format: 2 letters (country) + 3 alphanumeric (location)
 * Example: CNYTN (China, Yantian), PLGDN (Poland, Gdansk)
 */
export function isValidUnlocode(code: string | null | undefined): boolean {
  if (!code) return false
  return /^[A-Z]{2}[A-Z0-9]{3}$/.test(code.toUpperCase())
}
