/**
 * "Buyers who viewed this home also viewed" (Real Geeks parity, FHF's own
 * visitors only).
 *
 * The listing page posts one anonymous view per visitor per listing
 * (POST /listings/:mlsNumber/co-view). For a home X we take the most recent
 * visitors who viewed X, then rank the other homes they viewed by how many
 * of those visitors viewed them. A home needs MIN_CO_VIEWERS distinct
 * visitors, so one person's browsing trail is never shown on its own.
 * Only active, for-sale listings are returned; until enough co-views build
 * up the list is empty and the page keeps showing its Similar Homes row.
 */
import { ListingCoViewModel } from '../models/ListingCoView.js'

export const MIN_CO_VIEWERS = 2
export const MAX_ALSO_VIEWED = 8
const VISITOR_SAMPLE = 500
const CANDIDATE_LIMIT = 24

const VISITOR_ID_RE = /^[a-zA-Z0-9-]{16,64}$/

export function isValidVisitorId(v: unknown): v is string {
  return typeof v === 'string' && VISITOR_ID_RE.test(v)
}

export async function recordCoView(visitorId: string, mlsNumber: string, now = new Date()) {
  await ListingCoViewModel.updateOne(
    { visitorId, mlsNumber },
    { $set: { viewedAt: now } },
    { upsert: true },
  )
}

/** Pure: rank co-viewed MLS numbers by distinct visitors. Exported for tests. */
export function rankCoViewed(
  rows: Array<{ visitorId: string; mlsNumber: string }>,
  subjectMls: string,
  minViewers = MIN_CO_VIEWERS,
): string[] {
  const viewers = new Map<string, Set<string>>()
  for (const r of rows) {
    if (r.mlsNumber === subjectMls) continue
    let set = viewers.get(r.mlsNumber)
    if (!set) viewers.set(r.mlsNumber, (set = new Set()))
    set.add(r.visitorId)
  }
  return [...viewers.entries()]
    .filter(([, s]) => s.size >= minViewers)
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
    .map(([mls]) => mls)
}

/** MLS numbers co-viewed with subjectMls, best first (not yet status-checked). */
export async function coViewedMlsNumbers(subjectMls: string): Promise<string[]> {
  const recent = await ListingCoViewModel.find({ mlsNumber: subjectMls }, { visitorId: 1 })
    .sort({ viewedAt: -1 })
    .limit(VISITOR_SAMPLE)
    .lean()
  const visitorIds = recent.map((r) => r.visitorId)
  if (visitorIds.length < MIN_CO_VIEWERS) return []
  const rows = await ListingCoViewModel.find(
    { visitorId: { $in: visitorIds }, mlsNumber: { $ne: subjectMls } },
    { visitorId: 1, mlsNumber: 1 },
  ).lean()
  return rankCoViewed(rows, subjectMls).slice(0, CANDIDATE_LIMIT)
}

type ListingLike = { mlsNumber?: string; status?: string; lastStatus?: string; type?: string }

/** Pure: keep active for-sale listings, in co-view order. Exported for tests. */
export function keepActiveInOrder<T extends ListingLike>(order: string[], listings: T[]): T[] {
  const byMls = new Map<string, T>()
  for (const l of listings) {
    if (!l.mlsNumber || byMls.has(l.mlsNumber)) continue
    if (l.status !== 'A') continue
    if (['Sc', 'Pc', 'Lc', 'Auc'].includes(String(l.lastStatus || ''))) continue
    if (l.type && l.type.toLowerCase() !== 'sale') continue
    byMls.set(l.mlsNumber, l)
  }
  return order
    .map((m) => byMls.get(m))
    .filter((l): l is T => !!l)
    .slice(0, MAX_ALSO_VIEWED)
}
