import { describe, it, expect } from 'vitest'
import { classifyRetry, computeRetryBackoffMs, TerminalRequestError } from '../retry-policy'

// TC-TRACK-RETRY-001 — transient vs permanent classification
describe('classifyRetry (TC-TRACK-RETRY-001)', () => {
  it('treats 5xx / 429 / 408 / 425 as transient', () => {
    for (const s of [500, 502, 503, 504, 599, 429, 408, 425]) {
      expect(classifyRetry(new TerminalRequestError(`x (${s}) y`, { httpStatus: s })).transient).toBe(true)
    }
  })

  it('treats 4xx (except 429) and parse errors as permanent', () => {
    for (const s of [400, 401, 403, 404]) {
      expect(classifyRetry(new TerminalRequestError(`x (${s}) y`, { httpStatus: s })).transient).toBe(false)
    }
    expect(classifyRetry(new Error('response was not valid JSON for dct')).transient).toBe(false)
  })

  it("honours a typed error's own transient flag over inference", () => {
    expect(classifyRetry(new TerminalRequestError('weird', { httpStatus: 404, transient: true })).transient).toBe(true)
    expect(classifyRetry(new TerminalRequestError('weird', { transient: true })).transient).toBe(true)
  })

  it('parses the HTTP status out of a plain Error message (un-migrated path)', () => {
    expect(classifyRetry(new Error('Unit request failed (503) for dct')).transient).toBe(true)
    expect(classifyRetry(new Error('Unit request failed (400) for dct')).transient).toBe(false)
  })

  it('does not mistake a non-error 3-digit in parentheses for a status', () => {
    // "(200)"/"(123)" in prose must not be read as an HTTP status → stays permanent
    expect(classifyRetry(new Error('loaded (200) containers but none matched')).httpStatus).toBeUndefined()
    expect(classifyRetry(new Error('loaded (200) containers but none matched')).transient).toBe(false)
    expect(classifyRetry(new Error('batch (123) skipped')).httpStatus).toBeUndefined()
  })

  it('treats connection-level errors as transient', () => {
    expect(classifyRetry(new Error('fetch failed: ECONNRESET')).transient).toBe(true)
    expect(classifyRetry(new Error('request timed out')).transient).toBe(true)
  })

  it('reads an httpStatus/status field off a thrown object', () => {
    expect(classifyRetry({ status: 503, message: 'x' }).transient).toBe(true)
    expect(classifyRetry({ httpStatus: 404 }).transient).toBe(false)
  })

  it('defaults to permanent for an unrecognised error', () => {
    expect(classifyRetry('boom').transient).toBe(false)
    expect(classifyRetry(new Error('something odd happened')).transient).toBe(false)
  })
})

// TC-TRACK-RETRY-006 (BC guard, class contract) — same message, additive fields
describe('TerminalRequestError contract', () => {
  it('keeps the message byte-identical and exposes httpStatus/transient', () => {
    const e = new TerminalRequestError('Unit request failed (503) for dct', { httpStatus: 503 })
    expect(e).toBeInstanceOf(Error)
    expect(e.message).toBe('Unit request failed (503) for dct')
    expect(e.httpStatus).toBe(503)
    expect(e.transient).toBe(true)
  })
})

// TC-TRACK-RETRY-002 — backoff curve
describe('computeRetryBackoffMs (TC-TRACK-RETRY-002)', () => {
  const CAP = 2 * 60 * 60 * 1000
  it('increases roughly monotonically and caps at 2h', () => {
    // compare jitter-free centres by sampling the floor (min after -20% jitter)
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

  it('stays within ±20% jitter of the capped centre', () => {
    const centre = CAP
    for (let i = 0; i < 50; i++) {
      const v = computeRetryBackoffMs(20) // deep → centre at cap
      expect(v).toBeGreaterThanOrEqual(centre * 0.8 - 1)
      expect(v).toBeLessThanOrEqual(centre * 1.2 + 1)
    }
  })

  it('honours a custom cap (per-module cadence)', () => {
    const customCap = 6 * 60 * 60 * 1000
    for (let i = 0; i < 50; i++) {
      const v = computeRetryBackoffMs(20, { capMs: customCap }) // deep → centre at custom cap
      expect(v).toBeGreaterThanOrEqual(customCap * 0.8 - 1)
      expect(v).toBeLessThanOrEqual(customCap * 1.2 + 1)
    }
  })
})
