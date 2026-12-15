/**
 * Split a Repliers search into list-price ranges small enough to page through.
 *
 * Repliers returns at most 100 rows a page and stops returning rows once
 * pageNum × 100 reaches about 10,000 (see services/listingSitemapPlan.ts).
 * A walk over a bigger result set silently ends at that window, so ranges
 * are halved until each one's count fits.
 *
 * Ranges share their boundary price (minPrice and maxPrice are inclusive),
 * so a listing priced exactly on a boundary can come back twice. Callers
 * upsert by mlsNumber, which makes that harmless, and no fractional price
 * can fall between two ranges.
 */

export type PriceRange = { minPrice?: number; maxPrice?: number }

export const PRICE_SEGMENT_WINDOW = 9_900
const PRICE_CEILING = 100_000_000

export async function priceSegments(
  count: (range: PriceRange) => Promise<number>,
  window = PRICE_SEGMENT_WINDOW,
): Promise<Array<PriceRange & { count: number }>> {
  const split = async (lo: number, hi: number): Promise<Array<PriceRange & { count: number }>> => {
    const range: PriceRange = {
      // Repliers rejects minPrice=0; no minPrice also keeps unpriced rows.
      ...(lo > 0 ? { minPrice: lo } : {}),
      // The top range has no maxPrice so nothing above the ceiling is lost.
      ...(hi < PRICE_CEILING ? { maxPrice: hi } : {}),
    }
    const n = await count(range)
    if (n <= window || hi - lo <= 1) return [{ ...range, count: n }]
    const mid = Math.floor((lo + hi) / 2)
    return [...(await split(lo, mid)), ...(await split(mid, hi))]
  }
  return split(0, PRICE_CEILING)
}
