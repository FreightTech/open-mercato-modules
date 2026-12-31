import { describe, it, expect } from 'vitest'
import {
  isCarrierAllowedByShipsGoFilter,
  normalizeCarrierFilterList,
} from '../lib/shipsgo-carrier-filter'

/**
 * TC-TRACK-418 — ShipsGo fallback carrier filter (whitelist / blacklist).
 *
 * The pure predicate that gates which carriers may use the billed ShipsGo
 * aggregator. 'all' is the unfiltered default; 'allow' is a whitelist; 'deny'
 * is a blacklist. Codes are matched case-insensitively.
 */
describe('isCarrierAllowedByShipsGoFilter', () => {
  it("mode 'all' allows every carrier (and treats missing mode as 'all')", () => {
    expect(isCarrierAllowedByShipsGoFilter('all', [], 'oocl')).toBe(true)
    expect(isCarrierAllowedByShipsGoFilter('all', ['one'], 'oocl')).toBe(true)
    expect(isCarrierAllowedByShipsGoFilter(null, ['one'], 'oocl')).toBe(true)
    expect(isCarrierAllowedByShipsGoFilter(undefined, null, 'oocl')).toBe(true)
  })

  it("mode 'allow' permits only listed carriers (whitelist)", () => {
    expect(isCarrierAllowedByShipsGoFilter('allow', ['oocl', 'one'], 'oocl')).toBe(true)
    expect(isCarrierAllowedByShipsGoFilter('allow', ['oocl', 'one'], 'maersk')).toBe(false)
  })

  it("mode 'allow' with an empty list permits nothing", () => {
    expect(isCarrierAllowedByShipsGoFilter('allow', [], 'oocl')).toBe(false)
  })

  it("mode 'deny' permits everything except listed carriers (blacklist)", () => {
    expect(isCarrierAllowedByShipsGoFilter('deny', ['ecu', 'shipco'], 'ecu')).toBe(false)
    expect(isCarrierAllowedByShipsGoFilter('deny', ['ecu', 'shipco'], 'oocl')).toBe(true)
  })

  it("mode 'deny' with an empty list permits everything", () => {
    expect(isCarrierAllowedByShipsGoFilter('deny', [], 'oocl')).toBe(true)
  })

  it('matches carrier codes case-insensitively and ignores surrounding whitespace', () => {
    expect(isCarrierAllowedByShipsGoFilter('allow', ['OOCL'], 'oocl')).toBe(true)
    expect(isCarrierAllowedByShipsGoFilter('allow', [' oocl '], '  OOCL')).toBe(true)
    expect(isCarrierAllowedByShipsGoFilter('deny', ['Oocl'], 'OOCL')).toBe(false)
  })

  it('treats a missing/empty carrier as not-on-the-list (blocked by allow, permitted by deny)', () => {
    expect(isCarrierAllowedByShipsGoFilter('allow', ['oocl'], '')).toBe(false)
    expect(isCarrierAllowedByShipsGoFilter('allow', ['oocl'], null)).toBe(false)
    expect(isCarrierAllowedByShipsGoFilter('deny', ['oocl'], '')).toBe(true)
  })
})

describe('normalizeCarrierFilterList', () => {
  it('lower-cases, trims, drops blanks/non-strings, and de-duplicates', () => {
    expect(normalizeCarrierFilterList([' OOCL ', 'one', 'OOCL', '', '  ', 42 as never, null as never]))
      .toEqual(['oocl', 'one'])
  })

  it('returns an empty array for non-array input', () => {
    expect(normalizeCarrierFilterList(null)).toEqual([])
    expect(normalizeCarrierFilterList(undefined)).toEqual([])
  })
})
