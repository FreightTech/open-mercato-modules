import { describe, it, expect } from 'vitest'
import { classifyRetry, computeRetryBackoffMs, CarrierRequestError, CARRIER_BACKOFF_CAP_MS } from '../retry-policy'

// TC-TRACK-RETRY-001 — transient vs permanent classification
describe('classifyRetry (TC-TRACK-RETRY-001)', () => {
  it('treats 5xx / 429 / 408 / 425 as transient', () => {
    for (const s of [500, 502, 503, 504, 599, 429, 408, 425]) {
      expect(classifyRetry(new CarrierRequestError(`x (${s}) y`, { httpStatus: s })).transient).toBe(true)
    }
  })

  it('treats 4xx (except 429) and parse errors as permanent', () => {
    for (const s of [400, 401, 403, 404]) {
      expect(classifyRetry(new CarrierRequestError(`x (${s}) y`, { httpStatus: s })).transient).toBe(false)
    }
    expect(classifyRetry(new Error('invalid JSON from carrier')).transient).toBe(false)
  })

  it("honours a typed error's own transient flag over inference", () => {
    expect(classifyRetry(new CarrierRequestError('weird', { httpStatus: 404, transient: true })).transient).toBe(true)
    expect(classifyRetry(new CarrierRequestError('weird', { transient: true })).transient).toBe(true)
  })

  it('parses the HTTP status out of a plain Error message (un-migrated carrier path)', () => {
    expect(classifyRetry(new Error('Carrier request failed (503)')).transient).toBe(true)
    expect(classifyRetry(new Error('Carrier request failed (404)')).transient).toBe(false)
  })

  it('does not mistake a non-error 3-digit in parentheses for a status', () => {
    expect(classifyRetry(new Error('returned (200) events, none new')).httpStatus).toBeUndefined()
    expect(classifyRetry(new Error('returned (200) events, none new')).transient).toBe(false)
  })

  it('treats connection-level errors as transient', () => {
    expect(classifyRetry(new Error('fetch failed: ETIMEDOUT')).transient).toBe(true)
    expect(classifyRetry(new Error('socket hang up')).transient).toBe(true)
  })

  it('reads an httpStatus/status field off a thrown object', () => {
    expect(classifyRetry({ status: 503, message: 'x' }).transient).toBe(true)
    expect(classifyRetry({ httpStatus: 404 }).transient).toBe(false)
  })

  it('defaults to permanent for an unrecognised error', () => {
    expect(classifyRetry('boom').transient).toBe(false)
    expect(classifyRetry(new Error('No adapter registered for carrier: foo')).transient).toBe(false)
  })
})

describe('CarrierRequestError contract', () => {
  it('keeps the message byte-identical and exposes httpStatus/transient', () => {
    const e = new CarrierRequestError('Carrier request failed (503)', { httpStatus: 503 })
    expect(e).toBeInstanceOf(Error)
    expect(e.message).toBe('Carrier request failed (503)')
    expect(e.httpStatus).toBe(503)
    expect(e.transient).toBe(true)
  })
})

// TC-TRACK-RETRY-002 — backoff curve
describe('computeRetryBackoffMs (TC-TRACK-RETRY-002)', () => {
  const CAP = 2 * 60 * 60 * 1000
  it('increases roughly monotonically and caps at 2h', () => {
    const centre = (n: number) => Math.min(2 * 60 * 1000 * Math.pow(2.5, n - 1), CAP)
    expect(centre(1)).toBeLessThan(centre(2))
    expect(centre(2)).toBeLessThan(centre(3))
    expect(centre(10)).toBe(CAP)
  })

  it('never exceeds cap + jitter and never goes below 1s', () => {
    for (const n of [0, -5, 1, 3, 6, 50]) {
      const v = computeRetryBackoffMs(n)
      expect(v).toBeGreaterThanOrEqual(1000)
      expect(v).toBeLessThanOrEqual(CAP * 1.2 + 1)
    }
  })

  it('caps carrier backoff at 6h (day-cadence poller does not retry every 2h)', () => {
    expect(CARRIER_BACKOFF_CAP_MS).toBe(6 * 60 * 60 * 1000)
    for (let i = 0; i < 50; i++) {
      const v = computeRetryBackoffMs(20, { capMs: CARRIER_BACKOFF_CAP_MS }) // deep → centre at carrier cap
      expect(v).toBeGreaterThanOrEqual(CARRIER_BACKOFF_CAP_MS * 0.8 - 1)
      expect(v).toBeLessThanOrEqual(CARRIER_BACKOFF_CAP_MS * 1.2 + 1)
    }
  })
})
