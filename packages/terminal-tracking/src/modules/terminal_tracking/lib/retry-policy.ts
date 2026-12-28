/**
 * Retry classification + backoff for terminal poll failures.
 *
 * Why this exists: a short upstream outage (e.g. a terminal API returning 5xx
 * for ~45 min) used to burn a job's whole retry budget in minutes — failures
 * were retried every poll tick without any backoff — and flip it to the
 * terminal `'failed'` status, which neither the poller nor the ETA-window
 * reconcile ever leaves. A transient server-side blip must NOT permanently kill
 * a job. See spec `2026-12-28-terminal-tracking-transient-failure-backoff`.
 */

/** HTTP statuses that mean "try again later", not "this job is broken". */
const TRANSIENT_STATUSES = new Set([408, 425, 429])

function isTransientStatus(status: number): boolean {
  // Any 5xx is an upstream/server condition → transient. Plus the explicit set.
  return (status >= 500 && status <= 599) || TRANSIENT_STATUSES.has(status)
}

const NETWORK_ERROR_RE =
  /\b(etimedout|econnreset|econnrefused|econnaborted|enotfound|eai_again|epipe|socket hang up|network error|timed out|timeout|fetch failed)\b/i

/**
 * A terminal request that failed with a known HTTP status. Thrown by adapters
 * on a non-OK response. BC-safe: it is an `Error` subclass carrying the SAME
 * message adapters threw before, so consumers reading `.message` are unaffected;
 * `httpStatus` / `transient` are additive.
 */
export class TerminalRequestError extends Error {
  readonly httpStatus?: number
  readonly transient: boolean
  constructor(message: string, opts: { httpStatus?: number; transient?: boolean } = {}) {
    super(message)
    this.name = 'TerminalRequestError'
    this.httpStatus = opts.httpStatus
    this.transient =
      opts.transient ?? (typeof opts.httpStatus === 'number' ? isTransientStatus(opts.httpStatus) : false)
  }
}

function extractHttpStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const anyErr = err as Record<string, unknown>
    const candidate = anyErr.httpStatus ?? anyErr.status ?? anyErr.statusCode
    if (typeof candidate === 'number' && candidate >= 100 && candidate <= 599) return candidate
  }
  // Fallback: adapters embed the status as "... failed (503) for ...". Only a
  // 4xx/5xx in parentheses is read as a status, so prose like "(200) items" in
  // an unrelated error message cannot be mistaken for one.
  const msg = err instanceof Error ? err.message : String(err)
  const m = msg.match(/\((\d{3})\)/)
  if (m) {
    const parsed = Number(m[1])
    if (parsed >= 400 && parsed <= 599) return parsed
  }
  return undefined
}

/**
 * Classify a poll failure as transient (retry with backoff, never `failed`) or
 * permanent (counts toward the failure budget → `failed`). Honours a typed
 * error's own `transient` flag; otherwise infers from the HTTP status; otherwise
 * treats connection-level errors as transient; otherwise permanent.
 */
export function classifyRetry(err: unknown): { transient: boolean; httpStatus?: number } {
  if (err instanceof TerminalRequestError) return { transient: err.transient, httpStatus: err.httpStatus }
  const httpStatus = extractHttpStatus(err)
  if (typeof httpStatus === 'number') return { transient: isTransientStatus(httpStatus), httpStatus }
  const msg = err instanceof Error ? err.message : String(err)
  if (NETWORK_ERROR_RE.test(msg)) return { transient: true }
  return { transient: false }
}

const BACKOFF_BASE_MS = 2 * 60 * 1000 // 2 min
const BACKOFF_FACTOR = 2.5
const BACKOFF_CAP_MS = 2 * 60 * 60 * 1000 // 2 h
const BACKOFF_JITTER = 0.2 // ±20%

export type BackoffOptions = {
  /** First-attempt delay before jitter (default 2 min). */
  baseMs?: number
  /** Geometric growth per attempt (default 2.5×). */
  factor?: number
  /**
   * Ceiling for the backoff (default 2 h). Tune per module to its normal
   * cadence: a fast poller (terminal, 2 min) caps low; a daily poller
   * (carrier) caps higher so a long upstream outage is retried a few times a
   * day, not every couple of hours.
   */
  capMs?: number
  /** Jitter fraction, ±, applied to the capped delay (default 0.2). */
  jitter?: number
}

/**
 * Exponential backoff from the per-job attempt counter (`retryCount`):
 * with the defaults, ~2m → 5m → 12m → 31m → 78m → cap 120m, with ±20% jitter so
 * a fleet of jobs that failed together does not re-stampede the recovered API in
 * lockstep.
 */
export function computeRetryBackoffMs(attempt: number, opts: BackoffOptions = {}): number {
  const baseMs = opts.baseMs ?? BACKOFF_BASE_MS
  const factor = opts.factor ?? BACKOFF_FACTOR
  const capMs = opts.capMs ?? BACKOFF_CAP_MS
  const jitterFraction = opts.jitter ?? BACKOFF_JITTER
  const n = Math.max(1, Math.floor(Number.isFinite(attempt) ? attempt : 1))
  const raw = baseMs * Math.pow(factor, n - 1)
  const capped = Math.min(raw, capMs)
  const jitter = capped * jitterFraction * (Math.random() * 2 - 1)
  return Math.max(1000, Math.round(capped + jitter))
}
