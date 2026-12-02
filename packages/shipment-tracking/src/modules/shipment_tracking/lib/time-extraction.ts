import type { TrackingEventClassifierCode } from '../data/entities'

type EventInput = {
  eventCode: string
  eventClassifierCode?: TrackingEventClassifierCode | null
  eventDateTime: Date
  eventDateTimeOffset?: string | null
  eventCreatedDateTime?: Date | null
  locationUnlocode?: string | null
  /** VESSEL, RAIL, TRUCK, BARGE… — absent when the carrier does not say. */
  modeOfTransport?: string | null
}

type ShipmentContext = {
  originUnlocode?: string | null
  destinationUnlocode?: string | null
}

export type ExtractedTimes = {
  etd?: Date | null
  etdOffset?: string | null
  eta?: Date | null
  etaOffset?: string | null
  atd?: Date | null
  atdOffset?: string | null
  ata?: Date | null
  ataOffset?: string | null
}

function isAtLocation(eventLocation: string | null | undefined, target: string | null | undefined): boolean {
  if (!eventLocation || !target) return false
  return eventLocation.toUpperCase() === target.toUpperCase()
}

/**
 * Extracts ETD/ETA/ATD/ATA from cargo events.
 *
 * Logic:
 * - DEPA ACT at origin -> ATD
 * - DEPA PLN/EST at origin -> ETD
 * - ARRI ACT at destination -> ATA; with no ARRI ACT there, the first DISC ACT at destination (the cargo came off
 *   the vessel there) -> ATA. With the destination unknown, only a vessel's ARRI ACT counts, and only if the cargo
 *   was not loaded onto a vessel again after it (else it was a transshipment port, GEPARD-450). Rail and barge
 *   loads are on-carriage, never a reload.
 * - ARRI PLN/EST at destination -> ETA
 *
 * When multiple events match the same field, the latest one wins.
 * For EST/PLN events, we use eventCreatedDateTime (when estimate was published)
 * to ensure revised estimates supersede earlier ones.
 */
export function extractShipmentTimes(events: EventInput[], context: ShipmentContext): ExtractedTimes {
  const result: ExtractedTimes = {}

  // Sort events by createdDateTime (when published) if available, else eventDateTime
  // This ensures revised estimates (published later) supersede earlier ones
  const sorted = [...events].sort((eventA, eventB) => {
    const timeA = eventA.eventCreatedDateTime?.getTime() ?? eventA.eventDateTime.getTime()
    const timeB = eventB.eventCreatedDateTime?.getTime() ?? eventB.eventDateTime.getTime()
    return timeA - timeB
  })

  // GEPARD-450: the last actual LOAD — an ARRI before it was a stop on the way, not the arrival.
  const lastLoadAt = events.reduce<number>((max, event) => {
    const isLoad =
      event.eventCode.toUpperCase() === 'LOAD' &&
      event.eventClassifierCode === 'ACT' &&
      (!event.modeOfTransport || event.modeOfTransport === 'VESSEL')
    return isLoad ? Math.max(max, event.eventDateTime.getTime()) : max
  }, Number.NEGATIVE_INFINITY)
  let firstDiscAtDestination: EventInput | null = null

  for (const event of sorted) {
    const code = event.eventCode.toUpperCase()
    const classifierCode = event.eventClassifierCode
    const atOrigin = isAtLocation(event.locationUnlocode, context.originUnlocode)
    const atDestination = isAtLocation(event.locationUnlocode, context.destinationUnlocode)

    if (code === 'DEPA') {
      if (classifierCode === 'ACT' && (atOrigin || !context.originUnlocode)) {
        result.atd = event.eventDateTime
        result.atdOffset = event.eventDateTimeOffset ?? null
      } else if ((classifierCode === 'PLN' || classifierCode === 'EST') && (atOrigin || !context.originUnlocode)) {
        result.etd = event.eventDateTime
        result.etdOffset = event.eventDateTimeOffset ?? null
      }
    }

    if (code === 'DISC' && classifierCode === 'ACT' && atDestination) {
      if (!firstDiscAtDestination || event.eventDateTime.getTime() < firstDiscAtDestination.eventDateTime.getTime()) {
        firstDiscAtDestination = event
      }
    }

    if (code === 'ARRI') {
      const reloadedAfter = lastLoadAt > event.eventDateTime.getTime()
      const byVessel = !event.modeOfTransport || event.modeOfTransport === 'VESSEL'
      if (classifierCode === 'ACT' && (atDestination || (!context.destinationUnlocode && byVessel && !reloadedAfter))) {
        result.ata = event.eventDateTime
        result.ataOffset = event.eventDateTimeOffset ?? null
      } else if ((classifierCode === 'PLN' || classifierCode === 'EST') && (atDestination || !context.destinationUnlocode)) {
        result.eta = event.eventDateTime
        result.etaOffset = event.eventDateTimeOffset ?? null
      }
    }
  }

  if (!result.ata && firstDiscAtDestination) {
    result.ata = firstDiscAtDestination.eventDateTime
    result.ataOffset = firstDiscAtDestination.eventDateTimeOffset ?? null
  }

  return result
}
