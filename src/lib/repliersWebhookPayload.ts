/** Reading Repliers webhook deliveries (no I/O, so it is easy to test). */
import { timingSafeEqual } from 'node:crypto'

export function secretsMatch(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * The listings one delivery is about. `data` is one listing or a list of them;
 * a listing.deleted body carries only boardId + mlsNumber.
 */
export function listingRefsFromBody(body: Record<string, unknown>): Array<{ mlsNumber: string; boardId: number | null }> {
  const data = body['data']
  const rows = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : []
  const out: Array<{ mlsNumber: string; boardId: number | null }> = []
  for (const row of rows as Array<Record<string, unknown>>) {
    const mls = row?.['mlsNumber']
    if (typeof mls !== 'string' || !mls) continue
    const board = Number(row['boardId'])
    out.push({ mlsNumber: mls, boardId: Number.isFinite(board) && board > 0 ? board : null })
  }
  return out
}

/** Event name from the delivery: hook.event, else the subscription's own event. */
export function eventNameFromBody(body: Record<string, unknown>, fallback: string): string {
  const hook = body['hook'] as Record<string, unknown> | undefined
  const name = hook?.['event'] ?? body['event'] ?? body['type']
  return typeof name === 'string' && name ? name : fallback
}
