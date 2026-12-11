import { describe, it, expect } from 'vitest'
import {
  resolveTrackingProvider,
  DEFAULT_FALLBACK_ORDER,
  type TrackingFallbackProvider,
} from '../provider-resolution'

const fb = (...p: TrackingFallbackProvider[]) => new Set<TrackingFallbackProvider>(p)

describe('resolveTrackingProvider', () => {
  it('TC-TRACK-AIS-003: carrier wins whenever a direct adapter is available', () => {
    expect(
      resolveTrackingProvider({ carrierAvailable: true, availableFallbacks: fb('shipsgo', 'ais') }),
    ).toBe('carrier')
  })

  it('TC-TRACK-AIS-004: no carrier → first enabled fallback in default order (shipsgo before dockflow before ais)', () => {
    expect(
      resolveTrackingProvider({ carrierAvailable: false, availableFallbacks: fb('shipsgo', 'dockflow', 'ais') }),
    ).toBe('shipsgo')
    expect(
      resolveTrackingProvider({ carrierAvailable: false, availableFallbacks: fb('dockflow', 'ais') }),
    ).toBe('dockflow')
    expect(
      resolveTrackingProvider({ carrierAvailable: false, availableFallbacks: fb('ais') }),
    ).toBe('ais')
  })

  it('TC-TRACK-AIS-005: ais is the last resort — only chosen when nothing else is enabled', () => {
    // shipsgo+dockflow enabled but ais also enabled: ais must NOT win
    expect(
      resolveTrackingProvider({ carrierAvailable: false, availableFallbacks: fb('ais', 'dockflow') }),
    ).toBe('dockflow')
  })

  it('TC-TRACK-AIS-006: returns null when no provider can serve the carrier', () => {
    expect(
      resolveTrackingProvider({ carrierAvailable: false, availableFallbacks: fb() }),
    ).toBeNull()
  })

  it('honours a custom fallback order', () => {
    expect(
      resolveTrackingProvider({
        carrierAvailable: false,
        availableFallbacks: fb('shipsgo', 'ais'),
        fallbackOrder: ['ais', 'shipsgo'],
      }),
    ).toBe('ais')
  })

  it('a custom order that omits an enabled provider never selects it', () => {
    expect(
      resolveTrackingProvider({
        carrierAvailable: false,
        availableFallbacks: fb('dockflow'),
        fallbackOrder: ['shipsgo', 'ais'],
      }),
    ).toBeNull()
  })

  it('default order is shipsgo → dockflow → ais', () => {
    expect(DEFAULT_FALLBACK_ORDER).toEqual(['shipsgo', 'dockflow', 'ais'])
  })
})
