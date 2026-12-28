/**
 * A terminal's answer that says nothing about the box: the terminal was down (5xx), too busy (429), the connection
 * broke, or a maintenance page came instead of JSON. The adapters word them `Unit request failed (503) for dct`,
 * `… (429) …`, or carry the network or JSON error's own text. Such a fault ends with the terminal coming back; a job must not end with it.
 */
export function isPassingTerminalFault(message: string | null | undefined): boolean {
  if (!message) return false
  return /\((5\d\d|429)\)/.test(message)
    || /terminated|other side closed|socket hang ?up|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|timed? ?out/i.test(message)
    // A maintenance page served with 200 instead of the terminal's JSON.
    || /not valid JSON|Unexpected token/i.test(message)
}

/** First wait after the 10th passing fault in a row; it doubles with each further one, up to {@link PASSING_FAULT_MAX_WAIT_MS}. */
export const PASSING_FAULT_FIRST_WAIT_MS = 15 * 60_000
export const PASSING_FAULT_MAX_WAIT_MS = 6 * 60 * 60_000

/** How long a job waits before its next poll after `faultsOverLimit` passing faults past the retry limit (0 = the first). */
export function passingFaultWait(faultsOverLimit: number): number {
  return Math.min(PASSING_FAULT_FIRST_WAIT_MS * 2 ** Math.max(0, faultsOverLimit), PASSING_FAULT_MAX_WAIT_MS)
}
