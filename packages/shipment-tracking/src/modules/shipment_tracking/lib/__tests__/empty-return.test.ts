import {
  allContainersComplete,
  destinationArrivedBefore,
  isContainerComplete,
  isDestinationArrival,
  isEmptyGateIn,
  isFinalDelivery,
  type EmptyReturnEvent,
} from '../empty-return'

const DEST = 'PLGDN'

const arrivalAtDest = (code: 'ARRI' | 'DISC', at: string, daysAgo: number): EmptyReturnEvent => ({
  eventType: code === 'ARRI' ? 'TRANSPORT' : 'EQUIPMENT',
  eventCode: code,
  eventClassifierCode: 'ACT',
  locationUnlocode: at,
  eventDateTime: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
})

const emptyGateIn = (container: string, at?: string): EmptyReturnEvent => ({
  eventType: 'EQUIPMENT',
  eventCode: 'GTIN',
  eventClassifierCode: 'ACT',
  emptyIndicatorCode: 'EMPTY',
  equipmentReference: container,
  ...(at ? { eventDateTime: at } : {}),
})

/** One equipment event of `container` at `at` (ISO), actual unless said otherwise. */
const move = (
  container: string,
  code: string,
  empty: 'EMPTY' | 'LADEN' | null,
  at: string,
  location = 'XXAAA',
  classifier = 'ACT',
): EmptyReturnEvent => ({
  eventType: 'EQUIPMENT',
  eventCode: code,
  eventClassifierCode: classifier,
  emptyIndicatorCode: empty,
  equipmentReference: container,
  locationUnlocode: location,
  eventDateTime: at,
})

/** The vessel's arrival (job level, no container) at `location`. */
const vesselArrival = (location: string, at: string, classifier = 'ACT'): EmptyReturnEvent => ({
  eventType: 'TRANSPORT',
  eventCode: 'ARRI',
  eventClassifierCode: classifier,
  locationUnlocode: location,
  eventDateTime: at,
})

const delivered = (container: string): EmptyReturnEvent => ({
  eventType: 'EQUIPMENT',
  eventCode: 'DLVR',
  eventClassifierCode: 'ACT',
  equipmentReference: container,
})

const ladenGateOutAtDest = (container: string): EmptyReturnEvent => ({
  eventType: 'EQUIPMENT',
  eventCode: 'GTOT',
  eventClassifierCode: 'ACT',
  emptyIndicatorCode: 'LADEN',
  equipmentReference: container,
})

describe('empty-return', () => {
  describe('isEmptyGateIn', () => {
    it('matches an actual empty gate-in', () => {
      expect(isEmptyGateIn(emptyGateIn('C1'))).toBe(true)
    })

    it('rejects a laden gate-in (export origin)', () => {
      expect(isEmptyGateIn({ ...emptyGateIn('C1'), emptyIndicatorCode: 'LADEN' })).toBe(false)
    })

    it('rejects a planned/estimated empty gate-in', () => {
      expect(isEmptyGateIn({ ...emptyGateIn('C1'), eventClassifierCode: 'PLN' })).toBe(false)
      expect(isEmptyGateIn({ ...emptyGateIn('C1'), eventClassifierCode: 'EST' })).toBe(false)
    })

    it('rejects a non-gate-in equipment event', () => {
      expect(isEmptyGateIn({ ...emptyGateIn('C1'), eventCode: 'GTOT' })).toBe(false)
    })

    it('rejects a transport event', () => {
      expect(isEmptyGateIn({ ...emptyGateIn('C1'), eventType: 'TRANSPORT' })).toBe(false)
    })
  })

  describe('isFinalDelivery', () => {
    it('matches an actual DLVR (COSCO delivery to consignee)', () => {
      expect(isFinalDelivery(delivered('C1'))).toBe(true)
    })

    it('rejects a planned/estimated DLVR', () => {
      expect(isFinalDelivery({ ...delivered('C1'), eventClassifierCode: 'EST' })).toBe(false)
    })

    it('rejects a non-DLVR equipment event', () => {
      expect(isFinalDelivery(emptyGateIn('C1'))).toBe(false)
      expect(isFinalDelivery(ladenGateOutAtDest('C1'))).toBe(false)
    })
  })

  describe('isContainerComplete', () => {
    it('is true for empty gate-in or delivery', () => {
      expect(isContainerComplete(emptyGateIn('C1'))).toBe(true)
      expect(isContainerComplete(delivered('C1'))).toBe(true)
    })

    it('is false for a laden gate-out at destination (DCSA pickup, not empty return)', () => {
      expect(isContainerComplete(ladenGateOutAtDest('C1'))).toBe(false)
    })
  })

  describe('allContainersComplete', () => {
    /** A container discharged laden at the destination, then returned empty. */
    const backEmpty = (c: string): EmptyReturnEvent[] => [
      move(c, 'DISC', 'LADEN', '2026-06-01T10:00:00Z', DEST),
      emptyGateIn(c, '2026-06-05T10:00:00Z'),
    ]

    it('is true when every tracked container was returned empty after travelling laden', () => {
      const containers = new Set(['C1', 'C2'])
      const events = [...backEmpty('C1'), ...backEmpty('C2')]
      expect(allContainersComplete(events, containers, DEST)).toBe(true)
    })

    it('is true for a mixed job: one empty return, one COSCO delivery', () => {
      const containers = new Set(['C1', 'C2'])
      const events = [...backEmpty('C1'), delivered('C2')]
      expect(allContainersComplete(events, containers, DEST)).toBe(true)
    })

    it('is false when one container is missing its completion event', () => {
      const containers = new Set(['C1', 'C2'])
      const events = backEmpty('C1')
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
    })

    // Export with stuffing at the shipper's premises: the carrier reports the empty box
    // picked up at a depot and gated in EMPTY at the stuffing place, weeks before it sails.
    // That gate-in is the start of the journey, not its end.
    it('is false for an empty gate-in at the stuffing place, before the box ever moved laden', () => {
      const containers = new Set(['C1'])
      const events = [
        move('C1', 'GTOT', 'EMPTY', '2026-11-30T16:48:00Z', 'XXDEP'),
        move('C1', 'GTIN', 'EMPTY', '2026-12-01T07:45:00Z', 'XXSTF'),
        move('C1', 'STUF', 'LADEN', '2026-12-01T08:00:00Z', 'XXSTF', 'PLN'),
        move('C1', 'GTIN', 'LADEN', '2026-12-01T13:17:00Z', 'XXDEP'),
        move('C1', 'LOAD', 'LADEN', '2026-12-16T06:30:00Z', 'XXPOL', 'PLN'),
        move('C1', 'DISC', 'LADEN', '2027-02-01T06:00:00Z', DEST, 'PLN'),
      ]
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
    })

    it('is false for an empty box picked up and returned at origin with no voyage at all', () => {
      const containers = new Set(['C1'])
      const events = [
        move('C1', 'GTOT', 'EMPTY', '2026-10-15T13:01:00Z', 'XXPOL'),
        move('C1', 'GTIN', 'EMPTY', '2026-10-20T11:54:00Z', 'XXPOL'),
      ]
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
    })

    it('planned laden moves before the empty gate-in do not count', () => {
      const containers = new Set(['C1'])
      const events = [
        move('C1', 'LOAD', 'LADEN', '2026-12-06T23:00:00Z', 'XXPOL', 'PLN'),
        move('C1', 'GTIN', 'EMPTY', '2026-12-07T04:18:00Z', 'XXSTF'),
      ]
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
    })

    // Carrier never confirmed the discharge (only a planned one), but the box was loaded
    // laden and later came back empty at the destination: a real end of the journey.
    it('is true for an empty return after an actual laden load, without an actual discharge', () => {
      const containers = new Set(['C1'])
      const events = [
        move('C1', 'GTOT', 'EMPTY', '2026-09-02T03:54:00Z', 'XXDEP'),
        move('C1', 'GTIN', 'LADEN', '2026-09-09T14:35:00Z', 'XXTSP'),
        move('C1', 'LOAD', 'LADEN', '2026-09-15T00:46:00Z', 'XXTSP'),
        move('C1', 'DISC', 'LADEN', '2026-09-29T17:00:00Z', DEST, 'PLN'),
        move('C1', 'GTIN', 'EMPTY', '2026-10-08T20:05:00Z', DEST),
      ]
      expect(allContainersComplete(events, containers, DEST)).toBe(true)
    })

    it('is true for an empty return after the vessel actually arrived at the destination', () => {
      const containers = new Set(['C1'])
      const events = [vesselArrival(DEST, '2026-06-01T10:00:00Z'), emptyGateIn('C1', '2026-06-05T10:00:00Z')]
      expect(allContainersComplete(events, containers, DEST)).toBe(true)
      expect(allContainersComplete(events, containers, null)).toBe(false)
    })

    it('an arrival at another port (transshipment) does not count', () => {
      const containers = new Set(['C1'])
      const events = [vesselArrival('DEHAM', '2026-06-01T10:00:00Z'), emptyGateIn('C1', '2026-06-05T10:00:00Z')]
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
    })

    it('an empty gate-in before the laden move does not count, even when one comes later', () => {
      const containers = new Set(['C1'])
      const events = [
        move('C1', 'GTIN', 'EMPTY', '2026-12-01T07:45:00Z', 'XXSTF'),
        move('C1', 'GTIN', 'LADEN', '2026-12-01T13:17:00Z', 'XXDEP'),
      ]
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
      const back = [...events, move('C1', 'GTIN', 'EMPTY', '2027-02-10T09:00:00Z', DEST)]
      expect(allContainersComplete(back, containers, DEST)).toBe(true)
    })

    it('an actual move without the laden flag (a pickup) is not a laden move', () => {
      const containers = new Set(['C1'])
      const events = [
        move('C1', 'GTOT', null, '2026-11-30T16:48:00Z', 'XXDEP'),
        move('C1', 'GTIN', 'EMPTY', '2026-12-01T07:45:00Z', 'XXSTF'),
      ]
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
    })

    it('an empty discharge (repositioning) is not a laden move', () => {
      const containers = new Set(['C1'])
      const events = [
        move('C1', 'DISC', 'EMPTY', '2026-11-20T10:00:00Z', 'XXPOL'),
        move('C1', 'GTIN', 'EMPTY', '2026-11-25T10:00:00Z', 'XXSTF'),
      ]
      expect(allContainersComplete(events, containers, DEST)).toBe(false)
    })

    it('is false with only laden gate-outs at destination (DCSA not stopped by pickup)', () => {
      const containers = new Set(['C1'])
      const events = [ladenGateOutAtDest('C1')]
      expect(allContainersComplete(events, containers)).toBe(false)
    })

    it('is false with a planned (non-ACT) empty gate-in', () => {
      const containers = new Set(['C1'])
      const events = [{ ...emptyGateIn('C1'), eventClassifierCode: 'EST' as const }]
      expect(allContainersComplete(events, containers)).toBe(false)
    })

    it('is false for an empty container set (nothing discovered yet)', () => {
      expect(allContainersComplete([emptyGateIn('C1')], new Set())).toBe(false)
    })

    it('ignores completion events for containers not in the tracked set', () => {
      const containers = new Set(['C1'])
      const events = [...backEmpty('C1'), delivered('C9')]
      expect(allContainersComplete(events, containers, DEST)).toBe(true)
    })
  })

  describe('isDestinationArrival', () => {
    it('matches ARRI/DISC ACT at the destination', () => {
      expect(isDestinationArrival(arrivalAtDest('ARRI', DEST, 5), DEST)).toBe(true)
      expect(isDestinationArrival(arrivalAtDest('DISC', DEST, 5), DEST)).toBe(true)
    })

    it('rejects arrival at a non-destination (transshipment)', () => {
      expect(isDestinationArrival(arrivalAtDest('ARRI', 'DEHAM', 5), DEST)).toBe(false)
    })

    it('rejects a planned/estimated arrival', () => {
      expect(isDestinationArrival({ ...arrivalAtDest('ARRI', DEST, 5), eventClassifierCode: 'EST' }, DEST)).toBe(false)
    })

    it('rejects when the destination is unknown (null)', () => {
      expect(isDestinationArrival(arrivalAtDest('ARRI', DEST, 5), null)).toBe(false)
    })
  })

  describe('destinationArrivedBefore', () => {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

    it('is true when a destination arrival is older than the cutoff', () => {
      expect(destinationArrivedBefore([arrivalAtDest('DISC', DEST, 31)], DEST, cutoff)).toBe(true)
    })

    it('is false when the destination arrival is more recent than the cutoff', () => {
      expect(destinationArrivedBefore([arrivalAtDest('DISC', DEST, 20)], DEST, cutoff)).toBe(false)
    })

    it('is false for an old arrival at a non-destination UNLOCODE', () => {
      expect(destinationArrivedBefore([arrivalAtDest('DISC', 'DEHAM', 40)], DEST, cutoff)).toBe(false)
    })

    it('is false when the destination is unknown', () => {
      expect(destinationArrivedBefore([arrivalAtDest('DISC', DEST, 40)], null, cutoff)).toBe(false)
    })
  })
})
