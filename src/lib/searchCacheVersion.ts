/**
 * Listing search answers are cached (Redis 1 h, last-good 7 days) under their
 * search params. When a deploy changes what a filter means (board field
 * parity, closing dates...), an answer saved before it is wrong, and the
 * last-good copy is served whenever Repliers is busy: on Dec 19 2026 a
 * rate-limited recount got Dec 18's pre-fix counts (Clubhouse 0 on board 175
 * instead of 12,685). Every cache key carries the deployed commit, so a
 * deploy starts every search fresh (Andy: filtered results never come from
 * stale cache). Render sets RENDER_GIT_COMMIT.
 */
export const SEARCH_CACHE_VERSION = (process.env['RENDER_GIT_COMMIT'] ?? '').slice(0, 12) || 'local'
