import { fetch, type RequestInit as UndiciRequestInit } from 'undici'
import { proxyDispatcher, type FetchInitWithDispatcher } from './proxy'
import { terminalLogger } from '../../logger'

/** Outcome of an N4 HTTP request: status + the fully-read response body. */
export type N4Response = { status: number; ok: boolean; text: string }

export type N4RequestOptions = {
  /** Terminal proxy URL — egresses through an undici ProxyAgent when set. */
  proxyUrl?: string | null
  /** Per-attempt timeout (whole attempt: connect + headers + body). Default 30s. */
  timeoutMs?: number
  /** Extra attempts after the first, on transient network failures. Default 2. */
  retries?: number
  /** Base backoff between attempts (doubles each retry). Default 250ms. */
  retryBackoffMs?: number
  /** Extra attempts after the first, on an HTTP 429 (rate limited). Default 3. */
  rateLimitRetries?: number
  /** Cap on how long a single 429 back-off waits (honours Retry-After up to this). Default 60s. */
  maxRateLimitWaitMs?: number
  /**
   * Minimum gap between consecutive requests to the SAME host (process-wide),
   * so a poll cycle paces calls at the terminal's configured rate instead of
   * firing the whole token budget in a burst (which trips the terminal's own
   * 429). Default 0 (no pacing). Derive it from the terminal's rate limit
   * (windowSeconds / maxRequests).
   */
  minIntervalMs?: number
  /** Short label for logs (e.g. `"<terminalCode> /unit"`). */
  label?: string
}

const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_RETRIES = 2
const DEFAULT_BACKOFF_MS = 250
const DEFAULT_RATE_LIMIT_RETRIES = 3
const DEFAULT_MAX_RATE_LIMIT_WAIT_MS = 60_000

// undici raises these for a dropped/half-open/timed-out connection — all safe to
// retry (the request either never reached the server or got no usable response).
const TRANSIENT_CODES = new Set([
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  'EAI_AGAIN',
])

/**
 * A transient network failure (connection dropped/reset/timed out) — distinct
 * from an HTTP error *status*, which is a real answer and must not be retried.
 */
export function isTransientNetworkError(err: unknown): boolean {
  // AbortSignal.timeout() rejects with a TimeoutError DOMException.
  if (err instanceof DOMException && err.name === 'TimeoutError') return true
  const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } }
  const code = e?.code ?? e?.cause?.code
  if (code && TRANSIENT_CODES.has(code)) return true
  // undici surfaces a mid-flight peer socket close as `TypeError: terminated`
  // (cause: UND_ERR_SOCKET "other side closed"); match on message as a backstop.
  const msg = `${e?.message ?? ''} ${e?.cause?.message ?? ''}`
  return /terminated|other side closed|socket hang ?up|fetch failed/i.test(msg)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Parse an HTTP `Retry-After` header to a wait in ms, capped. Accepts both forms:
 * delta-seconds (`"120"`) and an HTTP-date (`"Wed, 21 Oct 2026 07:28:00 GMT"`).
 * Returns null when absent/unparseable so the caller falls back to exponential
 * backoff. Never returns negative; clamps to `capMs`.
 */
export function parseRetryAfterMs(header: string | null | undefined, capMs: number): number | null {
  if (!header) return null
  const trimmed = header.trim()
  if (/^\d+$/.test(trimmed)) return Math.min(capMs, Number(trimmed) * 1000)
  const at = Date.parse(trimmed)
  if (Number.isFinite(at)) return Math.min(capMs, Math.max(0, at - Date.now()))
  return null
}

// Process-wide per-host pacing. A single worker runs one poll cycle, so a module
// Map is enough to spread a terminal's requests evenly instead of bursting. Each
// caller reserves the next slot before awaiting, so concurrent callers queue.
const nextAllowedAt = new Map<string, number>()

async function paceHost(host: string, minIntervalMs: number): Promise<void> {
  if (minIntervalMs <= 0) return
  const now = Date.now()
  const at = Math.max(now, nextAllowedAt.get(host) ?? 0)
  nextAllowedAt.set(host, at + minIntervalMs)
  const wait = at - now
  if (wait > 0) await sleep(wait)
}

/**
 * Perform one N4 HTTP request and ALWAYS fully read the response body — even on a
 * non-2xx status — returning `{ status, ok, text }`. Callers inspect `status`
 * and parse `text`; they never touch the live response stream.
 *
 * Why drain the body unconditionally: undici holds the keep-alive socket open
 * while a response body is unread. The previous code threw on a non-ok status
 * (e.g. Baltic Hub's Cloudflare allowlist 403) WITHOUT reading the body, leaving
 * a dangling stream. When the peer later closed that socket, undici errored the
 * orphaned body controller with no reader attached, surfacing an *unhandled*
 * `TypeError: terminated`. Under Node's default unhandled-rejection policy that
 * killed the queue-worker process and took the whole server down. Reading the
 * body inside this `try` means any mid-stream close rejects an awaited call here,
 * where it is caught and (when transient) retried — it can never escape.
 *
 * Each attempt is bounded by an AbortSignal timeout, and two kinds of failure are
 * retried: transient connection drops (exponential backoff) and HTTP 429 rate
 * limiting (honours `Retry-After`, else exponential backoff, capped). An HTTP 429
 * is a real answer, not a drop, so it is retried on its own budget and — like any
 * other status — returned (not thrown) once its retries are exhausted. Requests
 * to one host are paced at `minIntervalMs` so a cycle does not burst past the
 * terminal's own limit.
 */
export async function n4Request(
  url: string,
  init: Omit<FetchInitWithDispatcher, 'dispatcher' | 'signal'>,
  options: N4RequestOptions = {},
): Promise<N4Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const retries = options.retries ?? DEFAULT_RETRIES
  const backoffMs = options.retryBackoffMs ?? DEFAULT_BACKOFF_MS
  const rateLimitRetries = options.rateLimitRetries ?? DEFAULT_RATE_LIMIT_RETRIES
  const maxRateLimitWaitMs = options.maxRateLimitWaitMs ?? DEFAULT_MAX_RATE_LIMIT_WAIT_MS
  const minIntervalMs = options.minIntervalMs ?? 0
  const dispatcher = proxyDispatcher(options.proxyUrl)
  const label = options.label ?? url
  const host = (() => { try { return new URL(url).host } catch { return url } })()

  let networkAttempt = 0
  let rateLimitAttempt = 0
  let lastErr: unknown
  for (;;) {
    await paceHost(host, minIntervalMs)
    try {
      // `fetch` is imported from undici (not the global) so the request driver
      // and the `dispatcher` (a ProxyAgent from the SAME undici) belong to one
      // instance. With the global fetch — Node's *built-in* undici — driving a
      // dispatcher from this package's *bundled* undici, a peer socket reset
      // makes the bundled dispatcher call the built-in fetch's onAborted, which
      // throws `TypeError: terminated` from a detached socket-close handler that
      // no try/catch here can see — it escaped as an uncaughtException and killed
      // the worker. Same-instance, that reset rejects the awaited call below,
      // where it is caught and (when transient) retried.
      const res = await fetch(url, {
        ...init,
        dispatcher,
        signal: AbortSignal.timeout(timeoutMs),
      } as UndiciRequestInit)
      const retryAfter = res.headers.get('retry-after')
      // Drain the body within this try — see the doc comment above. This is the
      // line that prevents the dangling-stream unhandled rejection.
      const text = await res.text()
      // 429 is a real answer (the terminal throttled us): back off and retry on a
      // dedicated budget, honouring Retry-After. Exhausted → return it like any status.
      if (res.status === 429 && rateLimitAttempt < rateLimitRetries) {
        const wait = parseRetryAfterMs(retryAfter, maxRateLimitWaitMs)
          ?? Math.min(maxRateLimitWaitMs, backoffMs * 2 ** rateLimitAttempt)
        rateLimitAttempt += 1
        terminalLogger.warn('N4 request rate limited (429) — backing off', {
          label,
          attempt: rateLimitAttempt,
          maxAttempts: rateLimitRetries + 1,
          waitMs: wait,
          retryAfter: retryAfter ?? null,
        })
        await sleep(wait)
        continue
      }
      return { status: res.status, ok: res.ok, text }
    } catch (err) {
      lastErr = err
      if (networkAttempt < retries && isTransientNetworkError(err)) {
        const wait = backoffMs * 2 ** networkAttempt
        networkAttempt += 1
        terminalLogger.warn('N4 request transient failure — retrying', {
          label,
          attempt: networkAttempt,
          maxAttempts: retries + 1,
          waitMs: wait,
          message: err instanceof Error ? err.message : String(err),
        })
        await sleep(wait)
        continue
      }
      throw err
    }
  }
}
