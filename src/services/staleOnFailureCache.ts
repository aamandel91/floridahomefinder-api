/**
 * In-process cache for expensive rebuilds (the listing sitemap inventory is
 * ~545 Repliers calls). One rebuild runs at a time per key. When a rebuild
 * fails (a Repliers 429 aborts the whole walk, since 429s are never re-sent),
 * the last good value keeps being served and no new rebuild starts until the
 * cooldown passes, so a burst of requests can't restart the walk again and
 * again.
 */
export class StaleOnFailureCache<T> {
  private entries = new Map<string, { expiresAt: number; value: T }>()
  private inflight = new Map<string, Promise<T>>()
  private failedUntil = new Map<string, { until: number; error: unknown }>()

  constructor(
    private failCooldownMs: number,
    private now: () => number = Date.now,
  ) {}

  async get(key: string, ttlMs: number, build: () => Promise<T>): Promise<T> {
    const entry = this.entries.get(key)
    if (entry && entry.expiresAt > this.now()) return entry.value

    const failed = this.failedUntil.get(key)
    if (failed && failed.until > this.now()) {
      if (entry) return entry.value
      throw failed.error
    }

    const running = this.inflight.get(key)
    if (running) return running

    const promise = build()
      .then((value) => {
        this.entries.set(key, { expiresAt: this.now() + ttlMs, value })
        this.failedUntil.delete(key)
        return value
      })
      .catch((error: unknown) => {
        this.failedUntil.set(key, { until: this.now() + this.failCooldownMs, error })
        if (entry) {
          console.warn('[staleOnFailureCache] rebuild failed, serving last good value', key)
          return entry.value
        }
        throw error
      })
      .finally(() => {
        if (this.inflight.get(key) === promise) this.inflight.delete(key)
      })
    this.inflight.set(key, promise)
    return promise
  }

  clear(): void {
    this.entries.clear()
    this.inflight.clear()
    this.failedUntil.clear()
  }
}
