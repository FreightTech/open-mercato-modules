import type { TrackingProvider } from '../data/entities'

/**
 * Carrier → fallback provider selection.
 *
 * A tracking job is served by the **direct carrier adapter** when one is
 * registered for the carrier; otherwise the system walks an ordered list of
 * **fallback** providers and takes the first one the tenant has enabled. This
 * mirrors ShipsGo/Dockflow being "any-carrier" aggregators and AIS being a
 * last-resort, vessel-only source.
 *
 * The order is a single tenant-level list (not per-config priority columns), so
 * there is one place to reason about precedence. `ais` is intentionally last —
 * it yields position/ETA only, so a real carrier or aggregator feed always wins.
 */
export type TrackingFallbackProvider = Exclude<TrackingProvider, 'carrier'>

/** Default fallback order when a tenant has not customised it. AIS last. */
export const DEFAULT_FALLBACK_ORDER: TrackingFallbackProvider[] = ['shipsgo', 'dockflow', 'ais']

export type ResolveProviderInput = {
  /** True when a direct DCSA adapter is registered for the carrier code. */
  carrierAvailable: boolean
  /** Fallbacks the tenant has enabled + configured (and that are runnable). */
  availableFallbacks: ReadonlySet<TrackingFallbackProvider>
  /** Tenant's fallback order; defaults to {@link DEFAULT_FALLBACK_ORDER}. */
  fallbackOrder?: readonly TrackingFallbackProvider[]
}

/**
 * Picks the provider for a new job: the direct carrier if available, else the
 * first enabled fallback in order. Returns `null` when nothing can serve the
 * carrier (caller should surface a clear "no provider" error).
 */
export function resolveTrackingProvider(input: ResolveProviderInput): TrackingProvider | null {
  if (input.carrierAvailable) return 'carrier'
  const order = input.fallbackOrder ?? DEFAULT_FALLBACK_ORDER
  for (const provider of order) {
    if (input.availableFallbacks.has(provider)) return provider
  }
  return null
}
