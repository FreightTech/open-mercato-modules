/**
 * Carrier filter for the ShipsGo fallback.
 *
 * ShipsGo is a billed, register-then-poll aggregator used as the fallback for
 * carriers with no direct DCSA adapter. A tenant that wants ShipsGo for only
 * SOME carriers — or everything except a few (e.g. LCL/NVOCC consolidators that
 * ShipsGo can't resolve, or a line it tracks poorly) — sets a filter on its
 * ShipsGoConfig row:
 *
 *   - `all`   → every carrier may use the ShipsGo fallback (the default).
 *   - `allow` → only carriers on the list (a whitelist). Empty list ⇒ none.
 *   - `deny`  → every carrier EXCEPT those on the list (a blacklist). Empty list ⇒ all.
 *
 * Carrier codes are matched case-insensitively (the system lower-cases SCACs
 * everywhere), so the stored list and the compared code are both normalized.
 *
 * This module is intentionally free of DB/ORM imports: the pure predicate is
 * shared by the provider (poll-path gate) and by any enrollment caller that
 * decides whether to route a carrier through ShipsGo in the first place.
 */

export const SHIPSGO_CARRIER_FILTER_MODES = ['all', 'allow', 'deny'] as const
export type ShipsGoCarrierFilterMode = (typeof SHIPSGO_CARRIER_FILTER_MODES)[number]

/** Lower-case + trim a carrier code for comparison and storage. */
export function normalizeCarrierCode(code: string): string {
  return code.trim().toLowerCase()
}

/** Normalize a stored/submitted carrier-code list: lower-cased, trimmed, non-empty, de-duplicated. */
export function normalizeCarrierFilterList(list: readonly unknown[] | null | undefined): string[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const code = normalizeCarrierCode(raw)
    if (code) seen.add(code)
  }
  return [...seen]
}

/**
 * Whether `carrierCode` may use the ShipsGo fallback under `mode` + `list`.
 * A missing/unknown mode is treated as `all`.
 */
export function isCarrierAllowedByShipsGoFilter(
  mode: ShipsGoCarrierFilterMode | null | undefined,
  list: readonly unknown[] | null | undefined,
  carrierCode: string | null | undefined,
): boolean {
  const resolvedMode = mode ?? 'all'
  if (resolvedMode === 'all') return true

  const code = carrierCode ? normalizeCarrierCode(carrierCode) : ''
  const set = new Set(normalizeCarrierFilterList(list))

  if (resolvedMode === 'allow') return code !== '' && set.has(code)
  // deny: everything except the listed carriers (an empty/unknown code is not on the list).
  return code === '' || !set.has(code)
}
