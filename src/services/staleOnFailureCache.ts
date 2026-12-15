/**
 * In-process cache for expensive rebuilds (the listing sitemap inventory is
 * ~545 Repliers calls and takes minutes when paced). Callers never wait for a
 * rebuild: `read` returns the current value, fresh or stale, and starts a
 * background rebuild when the value is missing or expired. One rebuild runs
 * at a time per key. After a failed rebuild (a Repliers 429 aborts the walk,
 * since 429s are never re-sent) no new rebuild starts until the cooldown
 * passes, so a burst of requests can't restart the walk again and again.
 */
export class StaleOnFailureCache<T> {
  private entries = new Map<string, { expiresAt: number; value: T }>()
  private inflight = new Set<string>()
  private failedUntil = new Map<string, number>()

  constructor(
    private failCooldownMs: number,
    private now: () => number = Date.now,
  ) {}

  /** The current value (undefined before the first build finishes). */
  read(key: string, ttlMs: number, build: () => Promise<T>): T | undefined {
    const entry = this.entries.get(key)
    const fresh = entry !== undefined && entry.expiresAt > this.now()
    const coolingDown = (this.failedUntil.get(key) ?? 0) > this.now()
    if (!fresh && !coolingDown && !this.inflight.has(key)) {
      this.inflight.add(key)
      build()
        .then((value) => {
          this.entries.set(key, { expiresAt: this.now() + ttlMs, value })
          this.failedUntil.delete(key)
        })
        .catch((error: unknown) => {
          this.failedUntil.set(key, this.now() + this.failCooldownMs)
          const msg = error instanceof Error ? error.message : String(error)
          console.warn('[staleOnFailureCache] rebuild failed', key, msg)
        })
        .finally(() => this.inflight.delete(key))
    }
    return entry?.value
  }

  clear(): void {
    this.entries.clear()
    this.inflight.clear()
    this.failedUntil.clear()
  }
}
