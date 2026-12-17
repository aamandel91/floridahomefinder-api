import type { McpAuth } from './tools/helpers.js'

/**
 * Per-key limits, in memory (one Render instance). Two windows:
 * - every MCP request: REQUESTS_PER_MINUTE per key (routes/mcp.ts);
 * - heavy tools that call SureSend or Repliers many times (seller_report,
 *   leads_follow_up, listing_prospects, home_value...): HEAVY_PER_MINUTE.
 */
export const REQUESTS_PER_MINUTE = 120
export const HEAVY_PER_MINUTE = 8
const WINDOW_MS = 60_000

const windows = new Map<string, number[]>()

/** Pure-ish: records a hit and returns seconds to wait, or 0 when allowed. */
export function hit(key: string, max: number, now = Date.now()): number {
  const list = (windows.get(key) ?? []).filter((t) => now - t < WINDOW_MS)
  if (list.length >= max) {
    windows.set(key, list)
    return Math.max(1, Math.ceil((WINDOW_MS - (now - list[0]!)) / 1000))
  }
  list.push(now)
  windows.set(key, list)
  if (windows.size > 5000) {
    for (const [k, v] of windows) if (!v.some((t) => now - t < WINDOW_MS)) windows.delete(k)
  }
  return 0
}

/** Throws a clear "wait N seconds" error when this key ran too many heavy tools. */
export function takeHeavySlot(auth: McpAuth, tool: string): void {
  const wait = hit(`heavy:${auth.keyId ?? auth.keyName ?? 'anon'}`, HEAVY_PER_MINUTE)
  if (wait) {
    throw new Error(
      `Rate limit: ${HEAVY_PER_MINUTE} heavy lookups a minute per key (${tool}). Wait ${wait} seconds, then try again; don't retry at once.`,
    )
  }
}

export function resetRateLimits(): void {
  windows.clear()
}
